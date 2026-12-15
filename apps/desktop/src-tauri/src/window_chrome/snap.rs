//! The WebView2 child consumes hit tests before the Tauri window sees them.
//! Give just the maximize target a transparent HWND. Windows then provides the
//! Snap flyout, while the DOM button remains the keyboard / accessible control.
use super::maximize_bounds;
use std::cell::Cell;
use tauri::{Emitter, WebviewWindow, WindowEvent};
use windows::{
    core::w,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::ValidateRect,
        UI::{
            HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
            Input::KeyboardAndMouse::*,
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    },
};

struct Target {
    window: WebviewWindow,
    state: Cell<&'static str>,
}

impl Target {
    fn update(&self, state: &'static str) {
        if self.state.replace(state) != state {
            let _ = self.window.emit("caption-maximize", state);
        }
    }
}

pub(super) fn install(window: &WebviewWindow) -> tauri::Result<()> {
    let parent = window.hwnd()?;
    // Construct and subclass on the GUI thread. The parent owns the child.
    let child = unsafe {
        let child = CreateWindowExW(
            WS_EX_TRANSPARENT | WS_EX_NOACTIVATE,
            w!("STATIC"),
            None,
            WS_CHILD,
            0,
            0,
            0,
            0,
            Some(parent),
            None,
            None,
            None,
        )
        .map_err(std::io::Error::other)?;
        // Pass ownership to the subclass, which releases it on WM_NCDESTROY.
        let target = Box::into_raw(Box::new(Target {
            window: window.clone(),
            state: Cell::new("idle"),
        }));
        if !SetWindowSubclass(child, Some(button), 1, target as usize).as_bool() {
            let error = std::io::Error::last_os_error();
            drop(Box::from_raw(target));
            let _ = DestroyWindow(child);
            return Err(error.into());
        }
        position(child);
        child.0 as usize
    };

    window.on_window_event(move |event| {
        if matches!(
            event,
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }
        ) {
            unsafe { position(HWND(child as _)) };
        }
    });
    Ok(())
}

unsafe fn position(child: HWND) {
    let Ok(parent) = GetParent(child) else { return };
    let mut rect = RECT::default();
    if GetClientRect(parent, &mut rect).is_err() || rect.right == 0 {
        return;
    }
    let dpi = GetDpiForWindow(parent);
    // Leave Tauri's top resize strip unobstructed, even at fractional scales.
    let top = if IsZoomed(parent).as_bool() {
        0
    } else {
        GetSystemMetricsForDpi(SM_CYFRAME, dpi)
    };
    let (left, width, height) = maximize_bounds(rect.right, dpi, top);
    let _ = SetWindowPos(
        child,
        Some(HWND_TOP),
        left,
        top,
        width,
        height,
        SWP_NOACTIVATE | SWP_SHOWWINDOW,
    );
}

unsafe extern "system" fn button(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    id: usize,
    data: usize,
) -> LRESULT {
    // Only this subclass accesses the allocation, on the owning window thread.
    if msg == WM_NCDESTROY {
        let _ = RemoveWindowSubclass(hwnd, Some(button), id);
        drop(Box::from_raw(data as *mut Target));
        return DefSubclassProc(hwnd, msg, w, l);
    }
    let target = &*(data as *const Target);
    match msg {
        WM_NCHITTEST => return LRESULT(HTMAXBUTTON as isize),
        WM_ERASEBKGND => return LRESULT(1),
        WM_PAINT => {
            let _ = ValidateRect(Some(hwnd), None);
            return LRESULT(0);
        }
        WM_NCMOUSEMOVE if target.state.get() == "idle" => {
            let _ = TrackMouseEvent(&mut TRACKMOUSEEVENT {
                cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                dwFlags: TME_LEAVE | TME_NONCLIENT,
                hwndTrack: hwnd,
                ..Default::default()
            });
            target.update("hover");
        }
        WM_NCMOUSELEAVE | WM_CAPTURECHANGED => target.update("idle"),
        WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK => {
            SetCapture(hwnd);
            target.update("pressed");
            return LRESULT(0);
        }
        WM_LBUTTONUP if GetCapture() == hwnd => {
            let _ = ReleaseCapture();
            let mut pt = POINT::default();
            if GetCursorPos(&mut pt).is_ok() && WindowFromPoint(pt) == hwnd {
                if let Ok(parent) = GetParent(hwnd) {
                    let action = if IsZoomed(parent).as_bool() {
                        SC_RESTORE
                    } else {
                        SC_MAXIMIZE
                    };
                    let _ = PostMessageW(
                        Some(parent),
                        WM_SYSCOMMAND,
                        WPARAM(action as usize),
                        LPARAM(0),
                    );
                }
            }
            return LRESULT(0);
        }
        _ => {}
    }
    DefSubclassProc(hwnd, msg, w, l)
}

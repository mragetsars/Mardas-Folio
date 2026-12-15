//! The system owns window placement, resizing, and caption gestures. Only the
//! presentation of the main window's title is specific to Folio.
use std::path::Path;
use tauri::{App, WebviewWindowBuilder};

// Logical pixels, shared by the web layout and the Windows hit target.
const HEIGHT: i32 = 36;
const BUTTON_WIDTH: i32 = 46;

pub fn create_main_window(app: &App, profile: Option<&Path>) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .expect("main window configuration");
    let chrome = serde_json::json!({
        "platform": std::env::consts::OS,
        "brand": app.package_info().name,
        "height": HEIGHT,
        "buttonWidth": BUTTON_WIDTH,
    });
    let mut builder = WebviewWindowBuilder::from_config(app, config)?
        .visible(false)
        .initialization_script(format!("window.__FOLIO_CHROME__ = {chrome};"));
    if let Some(directory) = profile {
        builder = builder.data_directory(directory.to_owned());
    }

    #[cfg(windows)]
    let builder = builder.decorations(false).shadow(true);
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(14., 16.));

    let window = builder.build()?;
    #[cfg(target_os = "linux")]
    install_header(&window.gtk_window()?);
    #[cfg(windows)]
    if let Err(error) = snap::install(&window) {
        // The accessible web button still works without the optional hover target.
        eprintln!("Could not enable the Snap hover target: {error}");
    }
    if config.visible {
        window.show()?;
    }
    Ok(())
}

// Keep the user's decoration layout, click actions and compositor gestures.
// GTK must receive the titlebar before the top-level window is mapped.
#[cfg(target_os = "linux")]
fn install_header(window: &gtk::ApplicationWindow) {
    use gtk::prelude::*;
    let header = gtk::HeaderBar::builder()
        .show_close_button(true)
        .has_subtitle(false)
        .build();
    // GTK synchronizes later title changes when the header is attached.
    header.set_title(window.title().as_deref());

    // Respect GTK high contrast, native button sizes and theme foregrounds.
    let provider = gtk::CssProvider::new();
    let style = b"headerbar {
        min-height: 36px;
        padding: 0 8px;
        background-image: none;
        background-color: @theme_bg_color;
        border-bottom: 1px solid alpha(@theme_fg_color, 0.12);
        box-shadow: none;
    }";
    if let Err(error) = provider.load_from_data(style) {
        eprintln!("Could not style the GTK window header: {error}");
    } else {
        header
            .style_context()
            .add_provider(&provider, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION);
    }
    window.set_titlebar(Some(&header));
    header.show_all();
}

#[cfg(windows)]
mod snap;

// Work in client coordinates, independent of the monitor origin. Round each
// edge separately so adjacent targets share a boundary at fractional DPI.
#[cfg(any(windows, test))]
fn maximize_bounds(client_width: i32, dpi: u32, resize_strip: i32) -> (i32, i32, i32) {
    let px = |logical: i32| (logical * dpi as i32 + 48) / 96;
    let left = client_width - px(2 * BUTTON_WIDTH);
    let right = client_width - px(BUTTON_WIDTH);
    (left, right - left, px(HEIGHT) - resize_strip)
}

#[test]
fn snap_target_tracks_dpi_and_preserves_the_resize_strip() {
    assert_eq!(maximize_bounds(480, 96, 4), (388, 46, 32));
    assert_eq!(maximize_bounds(1200, 120, 5), (1085, 57, 40));
    assert_eq!(maximize_bounds(1920, 144, 0), (1782, 69, 54));
    assert_eq!(maximize_bounds(2560, 192, 8), (2376, 92, 64));
}

#[cfg(all(test, target_os = "linux"))]
#[test]
#[ignore = "requires a GTK display, run once per GDK_BACKEND"]
fn gtk_caption_follows_the_native_window_title() {
    use gtk::prelude::*;
    gtk::init().expect("GTK display");
    let window = gtk::ApplicationWindow::builder()
        .title("Mardas Folio")
        .build();
    install_header(&window);
    window.show_all();
    let bar = window
        .titlebar()
        .unwrap()
        .downcast::<gtk::HeaderBar>()
        .unwrap();
    assert!(bar.shows_close_button());
    assert!(bar.decoration_layout().is_none());
    assert!(bar.is_visible());
    assert_eq!(bar.title().as_deref(), Some("Mardas Folio"));
    window.set_title("کتابخانه — Mardas Folio");
    assert_eq!(bar.title().as_deref(), Some("کتابخانه — Mardas Folio"));
    window.close();
}

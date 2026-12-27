"""Page presentation for Web Studio previews."""

from __future__ import annotations

from .page_geometry import (
    CUSTOM_PAGE_DIMENSIONS_RE as STUDIO_PREVIEW_DIMENSIONS_RE,
)
from .page_geometry import (
    NAMED_PAGE_DIMENSIONS as STUDIO_PREVIEW_NAMED_PAGE_SIZES,
)
from .page_geometry import (
    PAGE_SIZE_NAME_RE as STUDIO_PREVIEW_PAGE_NAME_RE,
)
from .page_geometry import (
    validate_page_size,
)


def _studio_preview_page_dimensions(page_size: str | None) -> tuple[str, str]:
    """Return CSS width and height for Studio's screen-side PDF preview sheet."""
    try:
        page_size = validate_page_size(page_size)
    except ValueError:
        page_size = "A4"

    dimension_match = STUDIO_PREVIEW_DIMENSIONS_RE.fullmatch(page_size)
    if dimension_match:
        return dimension_match.group("width"), dimension_match.group("height")

    name_match = STUDIO_PREVIEW_PAGE_NAME_RE.fullmatch(page_size)
    if not name_match:
        return STUDIO_PREVIEW_NAMED_PAGE_SIZES["a4"]

    width, height = STUDIO_PREVIEW_NAMED_PAGE_SIZES.get(
        name_match.group("name").lower(), STUDIO_PREVIEW_NAMED_PAGE_SIZES["a4"]
    )
    if (name_match.group("orientation") or "").lower() == "landscape":
        width, height = height, width
    return width, height


def _studio_pdf_like_preview_css(page_size: str | None) -> str:
    """Inject screen-only CSS that makes renderer HTML read like a PDF-like sheet preview."""
    page_width, page_height = _studio_preview_page_dimensions(page_size)
    return f"""
  <style id="mardas-studio-preview-css">
    @media screen {{
      :root {{
        --md2pdf-preview-page-width: {page_width};
        --md2pdf-preview-page-height: {page_height};
        --md2pdf-preview-page-gap: 30px;
        --md2pdf-preview-scale: 1;
        --md2pdf-preview-shell-bg: #edf0f5;
        --md2pdf-preview-shell-bg-dark: #141823;
        --md2pdf-preview-label-bg: #ffffff;
      }}
      html {{
        min-height: 100%;
        background: var(--md2pdf-preview-shell-bg) !important;
        overflow-x: hidden;
        color-scheme: light;
        scrollbar-width: thin;
        scrollbar-color: #bdc7da transparent;
      }}
      html.md2pdf-preview-dark,
      html:has(body.md2pdf-mode-dark) {{
        color-scheme: dark;
        scrollbar-color: #4c5874 transparent;
      }}
      * {{
        scrollbar-width: thin;
        scrollbar-color: #bdc7da transparent;
      }}
      html.md2pdf-preview-dark *,
      html:has(body.md2pdf-mode-dark) * {{
        scrollbar-color: #4c5874 transparent;
      }}
      *::-webkit-scrollbar {{
        width: 10px;
        height: 10px;
      }}
      *::-webkit-scrollbar-track {{
        background: transparent;
      }}
      *::-webkit-scrollbar-thumb {{
        background: #bdc7da;
        border: 3px solid transparent;
        border-radius: 999px;
        background-clip: padding-box;
      }}
      html.md2pdf-preview-dark *::-webkit-scrollbar-thumb,
      html:has(body.md2pdf-mode-dark) *::-webkit-scrollbar-thumb {{
        background: #4c5874;
        background-clip: padding-box;
      }}
      *::-webkit-scrollbar-thumb:hover {{
        background: #5d6880;
        background-clip: padding-box;
      }}
      html.md2pdf-preview-dark *::-webkit-scrollbar-thumb:hover,
      html:has(body.md2pdf-mode-dark) *::-webkit-scrollbar-thumb:hover {{
        background: #a6b1c7;
        background-clip: padding-box;
      }}
      body {{
        min-height: 100%;
        min-width: 0;
        margin: 0 !important;
        padding: var(--md2pdf-preview-page-gap) 0 !important;
        background: var(--md2pdf-preview-shell-bg) !important;
        display: flex;
        flex-direction: column;
        align-items: center;
        overflow-x: hidden;
      }}
      body.md2pdf-mode-dark {{
        background: var(--md2pdf-preview-shell-bg-dark) !important;
        --md2pdf-preview-label-bg: #111111;
      }}
      .md2pdf-document {{
        width: var(--md2pdf-preview-page-width);
        min-height: var(--md2pdf-preview-page-height);
        margin: 0 auto var(--md2pdf-preview-page-gap) !important;
        padding: var(--page-margin-top) var(--page-margin-x) var(--page-margin-bottom) !important;
        box-shadow: 0 24px 74px rgba(15, 23, 42, .28), 0 0 0 1px rgba(15, 23, 42, .14);
        overflow: visible;
        flex: 0 0 auto;
        position: relative;
        isolation: isolate;
        zoom: var(--md2pdf-preview-scale);
      }}
      @supports not (zoom: 1) {{
        .md2pdf-document {{
          transform: scale(var(--md2pdf-preview-scale));
          transform-origin: top center;
        }}
      }}
      body:not(.md2pdf-mode-dark) .md2pdf-document {{
        background: #ffffff !important;
      }}
      body.md2pdf-mode-dark .md2pdf-document {{
        box-shadow: 0 24px 74px rgba(0, 0, 0, .72), 0 0 0 1px rgba(255, 255, 255, .12);
      }}
      .md2pdf-article {{
        max-width: none !important;
        margin: 0 !important;
        position: relative;
        z-index: 1;
      }}
      .md2pdf-page-break {{
        display: block !important;
        height: auto !important;
        min-height: 0 !important;
        margin: 18mm 0 !important;
        border: 0 !important;
        border-top: 1px dashed color-mix(in srgb, var(--accent, #2563eb) 48%, var(--line, #dbe3ef));
        overflow: visible !important;
        break-after: auto !important;
        page-break-after: auto !important;
        position: relative;
      }}
      .md2pdf-page-break::after {{
        content: "Explicit page break";
        position: absolute;
        left: 50%;
        top: -.85em;
        transform: translateX(-50%);
        padding: .1em .55em;
        border-radius: 999px;
        background: var(--md2pdf-preview-label-bg);
        color: var(--muted, #64748b);
        font: 700 9px/1.4 var(--font-en, Arial, sans-serif);
        letter-spacing: .08em;
        text-transform: uppercase;
        white-space: nowrap;
      }}
    }}
  </style>
  <script id="mardas-studio-preview-scale-script">
    (() => {{
      let refreshHandle = 0;
      const syncPreviewShellTheme = () => {{
        document.documentElement.classList.toggle(
          'md2pdf-preview-dark',
          Boolean(document.body && document.body.classList.contains('md2pdf-mode-dark'))
        );
      }};
      const updatePreviewScale = () => {{
        const root = document.documentElement;
        syncPreviewShellTheme();
        const page = document.querySelector('.md2pdf-document');
        if (!page) return;
        root.style.setProperty('--md2pdf-preview-scale', '1');
        const pageWidth = page.getBoundingClientRect().width;
        const viewportWidth = document.documentElement.clientWidth || window.innerWidth || pageWidth;
        const scale = Math.min(1, Math.max(0.28, (viewportWidth - 32) / Math.max(pageWidth, 1)));
        root.style.setProperty('--md2pdf-preview-scale', scale.toFixed(4));
      }};
      const refreshPreviewPageChrome = () => {{ updatePreviewScale(); }};
      const queueRefresh = () => {{
        if (refreshHandle) cancelAnimationFrame(refreshHandle);
        refreshHandle = requestAnimationFrame(refreshPreviewPageChrome);
      }};
      window.addEventListener('resize', queueRefresh);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueRefresh).catch(() => {{}});
      if (document.readyState === 'loading') {{
        document.addEventListener('DOMContentLoaded', queueRefresh, {{ once: true }});
      }} else {{
        queueRefresh();
      }}
      setTimeout(queueRefresh, 200);
    }})();
  </script>"""


def _inject_studio_preview_css(html_text: str, *, page_size: str | None) -> str:
    preview_css = _studio_pdf_like_preview_css(page_size)
    return html_text.replace("</head>", f"{preview_css}\n</head>", 1)

// HTML preview of an assistant `html` code block. Pure string builders (no DOM, no network).
//
// Model-written HTML is NEVER rendered in this page's document. It only ever travels as the escaped `srcdoc` attribute of an
// iframe whose sandbox grants no same-origin access, no forms, no popups, no top navigation, no modals and no downloads; the
// frame therefore has a unique opaque origin and cannot read or script this application, its storage or its cookies.
// Scripts are OFF unless the user turns them on for that one preview, and even then they run only inside the opaque origin.
//
// Two nested documents add defense in depth that does not depend on the sandbox flags alone:
//   outer (trusted wrapper, has no scripts of its own)  ->  inner (the model's HTML, wrapped in a locked-down skeleton)
// Both carry a Content-Security-Policy meta that allows only inline CSS and data: images/fonts/media: no network of any kind
// (connect/img/font/media/frame/form/base/object), and the outer policy's `frame-src about:` is checked against every
// navigation of the inner frame (link click, location change, meta refresh), so it cannot be sent to a remote page. Policies
// can only be intersected, so a CSP meta inside the model's HTML can only restrict further.

/** Largest source the preview accepts (characters). Larger blocks stay source-only. */
export const PREVIEW_MAX_CHARS = 200_000

export type PreviewWidth = 'fit' | 'tablet' | 'phone'

/** Maximum CSS width of the preview canvas per preset; `fit` uses the available column. */
export const PREVIEW_WIDTHS: Readonly<Record<PreviewWidth, string>> = { fit: '100%', tablet: '768px', phone: '390px' }

export const isHtmlLang = (lang: string): boolean => lang === 'html' || lang === 'htm'

export const canPreview = (code: string): boolean => code.length > 0 && code.length <= PREVIEW_MAX_CHARS

/** Value of the iframe `sandbox` attribute. Never contains same-origin, forms, popups, top-navigation, modals or downloads. */
export const previewSandbox = (scripts: boolean): string => (scripts ? 'allow-scripts' : '')

function csp(scripts: boolean, frames: string): string {
  return [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    'img-src data:',
    'font-src data:',
    'media-src data:',
    `script-src ${scripts ? "'unsafe-inline'" : "'none'"}`,
    "connect-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-src ${frames}`,
  ].join('; ')
}

/** Policy of the document that contains the model's HTML: nothing may be framed from it. */
export const innerPolicy = (scripts: boolean): string => csp(scripts, "'none'")

/** Policy of the wrapper: it may hold the one srcdoc frame, but no navigation of that frame may reach a network URL. */
export const outerPolicy = (scripts: boolean): string => csp(scripts, 'about:')

/** Escapes text for a double-quoted HTML attribute value. */
export function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** The framed document: locked-down head first, then the model's HTML untouched. */
export function buildInnerDocument(html: string, scripts: boolean): string {
  const body = html.replace(/\u0000/g, '\uFFFD')
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${escapeAttr(innerPolicy(scripts))}">` +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<base target="_blank">' +
    '<style>:root{color-scheme:light}html{background:#fff;color:#1f1d1a;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}body{margin:12px}</style>' +
    `</head><body>${body}</body></html>`
  )
}

/** The value for the visible iframe's `srcdoc`: a wrapper that holds the sandboxed inner frame. */
export function buildPreviewDocument(html: string, scripts: boolean): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${escapeAttr(outerPolicy(scripts))}">` +
    '<style>html,body{margin:0;height:100%;overflow:hidden;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style>' +
    `</head><body><iframe sandbox="${previewSandbox(scripts)}" referrerpolicy="no-referrer" srcdoc="${escapeAttr(buildInnerDocument(html, scripts))}"></iframe></body></html>`
  )
}

/**
 * Native Fullscreen API only paints descendants of `document.fullscreenElement`.
 * Portals that mount on `document.body` are invisible while a subtree is fullscreen.
 */
export function fullscreenSafePortalRoot(preferred?: Element | null): Element {
  if (typeof document === 'undefined') {
    throw new Error('fullscreenSafePortalRoot requires a document');
  }
  const fs = document.fullscreenElement;
  if (fs instanceof Element) {
    if (!preferred || preferred === fs || fs.contains(preferred)) return fs;
    return fs;
  }
  if (preferred instanceof Element) return preferred;
  return document.body;
}

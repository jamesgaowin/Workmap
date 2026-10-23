/**
 * macOS trackpad swipes navigate browser history when a horizontal wheel
 * reaches the viewport. While the pointer or focus is inside a canvas,
 * cancel that gesture. The canvas still receives the wheel and can pan.
 */

const LOCK = 'aimlink-no-history-swipe';
const roots = new Set<HTMLElement>();

function rootOwns(target: EventTarget | null): boolean {
  if (!(target instanceof Node)) return false;
  for (const root of roots) {
    if (root.contains(target)) return true;
  }
  return false;
}

function syncLock(): void {
  const active = [...roots].some((root) => root.matches(':hover') || root.contains(document.activeElement));
  document.documentElement.classList.toggle(LOCK, active);
}

function onWheel(event: WheelEvent): void {
  if (!rootOwns(event.target) || event.deltaX === 0) return;
  event.preventDefault();
}

let listening = false;

function listen(): void {
  if (listening) return;
  document.addEventListener('wheel', onWheel, { capture: true, passive: false });
  listening = true;
}

function unlisten(): void {
  if (!listening || roots.size > 0) return;
  document.removeEventListener('wheel', onWheel, { capture: true });
  document.documentElement.classList.remove(LOCK);
  listening = false;
}

export function bindHistorySwipeBlock(root: HTMLElement): () => void {
  roots.add(root);
  listen();
  const onEnter = () => document.documentElement.classList.add(LOCK);
  const onLeave = () => syncLock();
  root.addEventListener('pointerenter', onEnter);
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('focusin', onEnter);
  root.addEventListener('focusout', onLeave);
  syncLock();
  return () => {
    root.removeEventListener('pointerenter', onEnter);
    root.removeEventListener('pointerleave', onLeave);
    root.removeEventListener('focusin', onEnter);
    root.removeEventListener('focusout', onLeave);
    roots.delete(root);
    syncLock();
    unlisten();
  };
}

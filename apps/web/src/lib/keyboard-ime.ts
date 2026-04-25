import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/**
 * True when the key event is part of IME composition (e.g. confirming CJK input with Enter).
 * Do not treat {@link KeyboardEvent.key} `Enter` as an app shortcut in this case.
 */
export function isKeyboardEventFromImeComposition(e: ReactKeyboardEvent): boolean {
  const ne = e.nativeEvent as KeyboardEvent;
  if (ne.isComposing === true) return true;
  // Some engines still use keyCode 229 while processing IME
  if (ne.keyCode === 229) return true;
  return false;
}

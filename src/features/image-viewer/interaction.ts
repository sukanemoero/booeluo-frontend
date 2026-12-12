/** A thumbnail origin belongs to one viewer opening, not to a keyed image. */
export function createOpeningTransition(bounds: DOMRect | null) {
  let pending = bounds;
  return {
    take(): DOMRect | null { const origin = pending; pending = null; return origin; },
    discard(): void { pending = null; },
  };
}

/** The modal owns navigation even when a disabled or removed control loses focus. */
export function bindViewerKeyboard(modal: HTMLDialogElement, toolbar: HTMLElement, move: (direction: -1 | 1) => void): () => void {
  const doc = modal.ownerDocument;
  const ownsKeyboard = () => modal.open && !Array.from(doc.querySelectorAll('dialog[open]')).some(other => other !== modal);
  function restoreFocus() {
    const focused = doc.activeElement;
    if (ownsKeyboard() && (!modal.contains(focused) || focused?.matches(':disabled'))) toolbar.focus({ preventScroll: true });
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!ownsKeyboard() || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target;
    if (target instanceof Element) {
      if (target !== doc.body && target !== doc.documentElement && !modal.contains(target)) return;
      if (target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"],[role="listbox"]')) return;
    }
    event.preventDefault();
    restoreFocus();
    move(event.key === 'ArrowLeft' ? -1 : 1);
  }
  restoreFocus();
  doc.addEventListener('keydown', onKeyDown);
  return () => doc.removeEventListener('keydown', onKeyDown);
}

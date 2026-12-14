import { motionTiming } from '../../core/motion.ts';
import { motionAllowed } from '../../shared/ui/motion.ts';
/** Request coalescing is independent of presentation and stays enabled with motion off. */
export const viewerSelectionDwell = 150;
export const viewerMotion = Object.freeze({ ...motionTiming.viewer, settle: viewerSelectionDwell });

export function reducedViewerMotion(): boolean {
  return !motionAllowed('viewer');
}

/** Only the last requested selection may start a read. Cleanup invalidates late callbacks. */
export function scheduleViewerSelection<T>(selection: T, commit: (value: T) => void, delay: number = viewerMotion.settle): () => void {
  let active = true;
  const timer = setTimeout(() => { if (active) commit(selection); }, delay);
  return () => { active = false; clearTimeout(timer); };
}

/** The modal owns navigation even when a disabled or removed control loses focus. */
export function bindViewerKeyboard(modal: HTMLDialogElement, toolbar: HTMLElement, move: (direction: -1 | 1) => void, openDetail?: () => void, togglePanel?: () => void): () => void {
  const doc = modal.ownerDocument;
  const ownsKeyboard = () => modal.open && !Array.from(doc.querySelectorAll('dialog[open]')).some(other => other !== modal);
  function restoreFocus() {
    const focused = doc.activeElement;
    if (ownsKeyboard() && (!modal.contains(focused) || focused===modal || focused?.matches(':disabled'))) toolbar.focus({ preventScroll: true });
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!ownsKeyboard() || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
    const target = event.target;
    if (target instanceof Element) {
      if (target !== doc.body && target !== doc.documentElement && !modal.contains(target)) return;
      if (target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"],[role="listbox"]')) return;
    }
    if(event.key===' '||event.key==='Spacebar'){
      if(!togglePanel)return;
      const control=target instanceof Element?target.closest('button,a[href],summary,[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="menuitem"],[role="tab"]'):null;
      // Navigation/zoom buttons belong to the viewer's presentation surface.
      // Management, forms and other explicit actions retain native Space.
      if(control&&!control.closest('.viewer-nav-button,.viewer-panel-toggle,.media-zoom-group'))return;
      event.preventDefault();
      if(!event.repeat)togglePanel();
      return;
    }
    if (event.key === 'Enter') {
      // An explicitly focused control retains its native activation. Enter on
      // the viewer itself (initial toolbar focus or neutral media) opens detail.
      if (!openDetail || target instanceof Element && target.closest('button,a[href],summary,[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="menuitem"],[role="tab"]')) return;
      event.preventDefault();
      // Holding the key that opened the modal must not also open the detail.
      if (!event.repeat) openDetail();
      return;
    }
    event.preventDefault();
    restoreFocus();
    move(event.key === 'ArrowLeft' ? -1 : 1);
  }
  restoreFocus();
  doc.addEventListener('keydown', onKeyDown);
  return () => doc.removeEventListener('keydown', onKeyDown);
}

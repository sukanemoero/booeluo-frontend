import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import './confirm-dialog.css';

/** Native top-layer dialog; shared motion CSS owns entrance and reduced motion.
 * A modal is mounted only for an explicit user action. Never infer consent
 * from dismissal, Escape, or completion of an animation.
 */
export function WorkspaceDialog({ title, description, children, onDismiss, busy = false, icon = 'settings', wide = false }: {
  title: string; description?: string; children: ReactNode; onDismiss: () => void;
  busy?: boolean; icon?: IconName; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId(), descId = useId();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previous = document.activeElement;
    if (!node.open) node.showModal();
    node.querySelector<HTMLElement>('[data-dialog-initial-focus]')?.focus({ preventScroll: true });
    return () => {
      if (node.open) node.close();
      if (previous instanceof HTMLElement && previous.isConnected && !previous.matches(':disabled') && previous !== document.body) previous.focus({ preventScroll: true });
      else document.getElementById('main-content')?.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={'workspace-dialog' + (wide ? ' workspace-dialog-wide' : '')}
    aria-labelledby={titleId} aria-describedby={description ? descId : undefined}
    onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}>
    <header className="workspace-dialog-heading">
      <span className="workspace-dialog-icon"><Icon name={icon}/></span>
      <div><h2 id={titleId}>{title}</h2>{description && <p id={descId} className="muted small">{description}</p>}</div>
      <button type="button" className="icon-button workspace-dialog-close" aria-label="關閉視窗" disabled={busy} onClick={onDismiss}><Icon name="close"/></button>
    </header>
    {children}
  </dialog>;
}
export function ConfirmDialog({ title, description, target, confirmLabel, dangerous = false, busy = false, onDismiss, onConfirm }: {
  title: string; description: string; target?: ReactNode; confirmLabel: string; dangerous?: boolean; busy?: boolean;
  onDismiss: () => void; onConfirm: () => void;
}) {
  const submitted = useRef(false);
  return <WorkspaceDialog title={title} description={description} icon={dangerous ? 'alert' : 'shield'} busy={busy} onDismiss={onDismiss}>
    {target && <div className="workspace-dialog-target">{target}</div>}
    <footer className="workspace-dialog-actions">
      <button type="button" className="button" data-dialog-initial-focus disabled={busy} onClick={onDismiss}>取消</button>
      <button type="button" className={'button primary' + (dangerous ? ' confirm-danger' : '')} disabled={busy} onClick={() => {
        if (submitted.current || busy) return;
        submitted.current = true;
        onConfirm();
      }}>{confirmLabel}</button>
    </footer>
  </WorkspaceDialog>;
}

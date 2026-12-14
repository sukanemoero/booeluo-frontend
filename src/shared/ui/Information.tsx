import { motionEnabled } from '../../core/motion.ts';
import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { useDisclosureMotion, useTabIndicator } from './information-motion.ts';
import { chooseDisclosure, disclosureOpen, type DisclosureChoices, type InformationDensity } from './information-state.ts';

type DensityContext = { density: InformationDensity; setDensity: (density: InformationDensity) => void };
const Density = createContext<DensityContext>({ density: 'comfortable', setDensity: () => {} });

/** Scoped to the mounted app, never written to browser storage. */
export function InformationDensityProvider({ children }: { children: ReactNode }) {
  const [density, setDensity] = useState<InformationDensity>('comfortable');
  return <Density.Provider value={{ density, setDensity }}>{children}</Density.Provider>;
}
export function useInformationDensity() { return useContext(Density); }

type DisclosureProps = {
  title: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  animated?: boolean;
  /** Read-only detail only: do not mount expensive children while closed. */
  deferContent?: boolean;
};

/** Titles and summaries are display-only content, not interactive controls. */
function Disclosure({ title, summary, children, open, onOpen, animated = true, deferContent = false }: DisclosureProps & { open: boolean; onOpen: (open: boolean) => void }) {
  const id = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const animate = animated && motionEnabled('disclosure');
  const { moving, run } = useDisclosureMotion(animate,open);
  const body = <div ref={bodyRef} className="information-disclosure-body" id={id} hidden={!open && !moving} inert={!open} aria-hidden={!open || undefined}>{!deferContent||open||moving?children:null}</div>;
  return <div className={'information-disclosure' + (animate ? ' is-animated' : '')}>
    <button ref={buttonRef} type="button" className="information-disclosure-button" aria-expanded={open} aria-controls={id} aria-disabled={moving || undefined} onClick={() => run(() => {
      if (open && bodyRef.current?.contains(document.activeElement)) buttonRef.current?.focus({ preventScroll: true });
      onOpen(!open);
    })}>
      <Icon name="chevron" />
      <span className="information-disclosure-label"><span className="information-disclosure-title">{title}</span>{summary != null && <span className="information-disclosure-summary">{summary}</span>}</span>
    </button>
    {animate ? <div className="information-disclosure-motion" data-open={open} data-moving={moving}>
      <div className="information-disclosure-clip">{body}</div>
    </div> : body}
  </div>;
}

/** State follows live defaults until explicitly overridden. No effect resets it. */
export function CollapsibleSection(props: DisclosureProps) {
  const [choice, setChoice] = useState<boolean | undefined>();
  return <Disclosure {...props} open={choice ?? props.defaultOpen ?? false} onOpen={setChoice} />;
}
export function TechnicalDetails(props: DisclosureProps) {
  const { density } = useInformationDensity();
  return <CollapsibleSection {...props} defaultOpen={density === 'technical' || props.defaultOpen === true} />;
}

export type DisclosureItem = DisclosureProps & { id: string };
export function DisclosureGroup({ label, items }: { label: string; items: readonly DisclosureItem[] }) {
  const [choices, setChoices] = useState<DisclosureChoices>(() => new Map());
  const { density } = useInformationDensity();
  const ids = items.map(item => item.id);
  const all = (open: boolean) => setChoices(old => chooseDisclosure(old, ids, open));
  return <section className="information-group" aria-label={label}>
    {items.length > 1 && <div className="button-row information-group-actions">
      <button type="button" className="button" onClick={() => all(true)}>全部展開</button>
      <button type="button" className="button" onClick={() => all(false)}>全部收合</button>
    </div>}
    {items.map(({ id, ...item }) => <Disclosure key={id} {...item} open={disclosureOpen(choices, id, density === 'technical' || item.defaultOpen === true)} onOpen={open => setChoices(old => chooseDisclosure(old, [id], open))} />)}
  </section>;
}

export type HierarchyNode = {
  id: string;
  title: ReactNode;
  summary?: ReactNode;
  defaultOpen?: boolean;
  content?: ReactNode;
  children?: readonly HierarchyNode[];
};
/** Nested semantic lists and native buttons, not a custom ARIA tree widget. */
function TreeLevel({ nodes, label }: { nodes: readonly HierarchyNode[]; label?: string }) {
  return <ul className="information-tree" aria-label={label}>{nodes.map(node => <li key={node.id}>
    {node.content != null || node.children?.length ? <TechnicalDetails title={node.title} summary={node.summary} defaultOpen={node.defaultOpen ?? false}>
      {node.content}{node.children?.length ? <TreeLevel nodes={node.children} /> : null}
    </TechnicalDetails> : <div className="information-tree-leaf"><strong>{node.title}</strong>{node.summary != null && <span className="muted small">{node.summary}</span>}</div>}
  </li>)}</ul>;
}
export function TreeView({ label, nodes }: { label: string; nodes: readonly HierarchyNode[] }) { return <TreeLevel label={label} nodes={nodes} />; }

export type Property = readonly [label: string, value: ReactNode];
export function PropertyList({ items, label }: { items: readonly Property[]; label?: string }) {
  return <dl className="information-properties" aria-label={label}>{items.map(([key, value], index) => <div key={`${key}:${index}`}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
}
export type SummaryItem = { id: string; label: string; value: ReactNode; detail?: ReactNode };
export function SummaryStrip({ items, label, compact = false }: { items: readonly SummaryItem[]; label: string; compact?: boolean }) {
  return <dl className={`information-summary${compact ? ' information-summary-compact' : ''}`} aria-label={label}>{items.map(item => <div key={item.id}><dt>{item.label}</dt><dd>{item.value}{item.detail != null && <span className="information-summary-detail">{item.detail}</span>}</dd></div>)}</dl>;
}

/** Named group of native controls; no custom keyboard or domain behavior. */
export function CompactToolbar({ label, children }: { label: string; children: ReactNode }) {
  return <div className="information-toolbar" role="group" aria-label={label}>{children}</div>;
}

export type ViewTab<T extends string = string> = { id: T; label: string; disabledReason?: string };
/** A controlled view-selector button group, not an ARIA tab widget.
 * Keep selection, availability and view contents in the owning feature. */
export function WrappingTabs<T extends string>({ label, items, selected, onSelect, animated = true }: {
  label: string; items: readonly ViewTab<T>[]; selected: T; onSelect: (id: T) => void; animated?: boolean;
}) {
  const animate = animated && motionEnabled('tabs');
  const { rootRef, indicatorRef } = useTabIndicator(animate, selected, items);
  return <div ref={rootRef} className={'information-tabs' + (animate ? ' is-animated' : '')} role="group" aria-label={label}>
    {animate && <span ref={indicatorRef} className="information-tab-indicator" aria-hidden="true"/>}
    {items.map(item => <button key={item.id} type="button" aria-pressed={selected === item.id} disabled={item.disabledReason != null}
      onClick={() => { if (item.disabledReason == null) onSelect(item.id); }}>
      {item.label}{item.disabledReason != null && <span className="information-tab-reason">{item.disabledReason}</span>}
    </button>)}
  </div>;
}

/** Non-interactive row container. Navigation and actions are explicit children. */
export function ResourceRow({ visual, primary, secondary, status, actions }: {
  visual?: ReactNode; primary: ReactNode; secondary?: ReactNode; status?: ReactNode; actions?: ReactNode;
}) {
  return <div className="information-resource-row">
    <div className="information-resource-main">
      {visual != null && <div className="information-resource-visual">{visual}</div>}
      <div className="information-resource-text">
        <div className="information-resource-primary">{primary}</div>
        {secondary != null && <div className="information-resource-secondary">{secondary}</div>}
      </div>
    </div>
    {status != null && <div className="information-resource-status">{status}</div>}
    {actions != null && <div className="information-resource-actions">{actions}</div>}
  </div>;
}

/** For already authorized, non-secret technical text. Never fetches or persists data. */
export function CopyableValue({ label, value }: { label: string; value: string }) {
  const [feedback, setFeedback] = useState<{ value: string; message: string } | null>(null);
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(value);
      setFeedback({ value, message: '已複製' });
    } catch {
      setFeedback({ value, message: '無法使用剪貼簿，請選取文字手動複製。' });
    }
  };
  return <div className="information-copyable">
    <code>{value}</code>
    <button type="button" className="button small-button" aria-label={`複製${label}`} onClick={() => { void copy(); }}>複製</button>
    <span className="information-copy-feedback" role="status">{feedback?.value === value ? feedback.message : ''}</span>
  </div>;
}

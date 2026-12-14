import { motionTiming, motionEasing, uploadRowGuardMs } from '../../core/motion.ts';
import { motionAllowed } from '../../shared/ui/motion.ts';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

type Phase = 'collapsed' | 'expanding' | 'expanded' | 'collapsing';
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;
type Layout = Readonly<{ height: number; boxes: ReadonlyMap<string, Box> }>;
type MotionState = Readonly<{ phase: Phase; closingDetails: Box | null }>;

const timings = motionTiming.uploadRow;
// The full-height selection rail is positioned against the row itself and
// follows its animated height. Do not include it in FLIP translations.
const parentSelectors = ['.upload-row-visual', '.upload-info', '.upload-row-status', '.upload-row-actions'] as const;
const selectors = [...parentSelectors, '.queue-preview', '.upload-details-toggle', '.pipeline-main', '.pipeline-steps', '.upload-row-details'] as const;

function measure(row: HTMLLIElement): Layout {
  const outer = row.getBoundingClientRect();
  const boxes = new Map<string, Box>();
  for (const selector of selectors) {
    const element = row.querySelector<HTMLElement>(selector);
    if (!element || element.hidden) continue;
    const box = element.getBoundingClientRect();
    boxes.set(selector, { x: box.left - outer.left - row.clientLeft, y: box.top - outer.top - row.clientTop, width: box.width, height: box.height });
  }
  return { height: outer.height, boxes };
}

/**
 * Presentation-only, one live DOM tree per row. Measure the intrinsic layouts
 * before/after the disclosure changes, then animate real row height so siblings
 * move in normal flow. Invert only individual positions and graphical sizes:
 * never scale text, clone media, or keep a fixed height once motion settles.
 */
export function useUploadRowMotion() {
  const rowRef = useRef<HTMLLIElement>(null);
  const pending = useRef<Layout | null>(null);
  const locked = useRef(false);
  const [state, setState] = useState<MotionState>({ phase: 'collapsed', closingDetails: null });
  const { phase, closingDetails } = state;
  const expanded = phase === 'expanding' || phase === 'expanded';
  const moving = phase === 'expanding' || phase === 'collapsing';
  const detailsStyle: CSSProperties | undefined = closingDetails
    ? { top: closingDetails.y, left: closingDetails.x, width: closingDetails.width }
    : undefined;

  const toggle = () => {
    // The synchronous guard also covers multiple keyboard/pointer events before
    // React commits aria-disabled. Ignore them; do not queue a later reversal.
    if (locked.current || moving) return;
    const row = rowRef.current;
    if (row && expanded && row.querySelector('.upload-row-details')?.contains(document.activeElement)) {
      row.querySelector<HTMLElement>('.upload-details-toggle')?.focus({ preventScroll: true });
    }
    const target = !expanded;
    if (!row || typeof row.animate !== 'function' || !motionAllowed('uploadRow')) {
      setState({ phase: target ? 'expanded' : 'collapsed', closingDetails: null });
      return;
    }
    const before = measure(row);
    pending.current = before;
    locked.current = true;
    setState({ phase: target ? 'expanding' : 'collapsing', closingDetails: target ? null : before.boxes.get('.upload-row-details') ?? null });
  };

  useLayoutEffect(() => {
    if (phase !== 'expanding' && phase !== 'collapsing') return;
    const opening = phase === 'expanding';
    const row = rowRef.current;
    const before = pending.current;
    pending.current = null;
    const settle = () => {
      locked.current = false;
      setState({ phase: opening ? 'expanded' : 'collapsed', closingDetails: null });
    };
    if (!row || !before) { settle(); return; }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!motionAllowed('uploadRow')) { settle(); return; }

    const after = measure(row);
    const duration = opening ? timings.open : timings.close;
    const easing = motionEasing.standard;
    const animations: Animation[] = [];
    let observer: ResizeObserver | undefined;
    const cancelVisuals = () => {
      observer?.disconnect();
      for (const animation of animations) animation.cancel();
    };
    const play = (element: HTMLElement, keyframes: Keyframe[], ms: number, delay: number = timings.delay) => {
      animations.push(element.animate(keyframes, { duration: ms, delay, easing, fill: 'backwards' }));
    };

    // Child deltas are relative to the animated parent's delta. This prevents
    // moving the same preview or progress bar twice as its container shifts.
    const delta = (selector: string) => {
      const from = before.boxes.get(selector);
      const to = after.boxes.get(selector);
      return from && to ? { x: from.x - to.x, y: from.y - to.y } : { x: 0, y: 0 };
    };
    const move = (selector: string, parent?: string, stretch = false, ms: number = duration) => {
      const element = row.querySelector<HTMLElement>(selector);
      const from = before.boxes.get(selector);
      const to = after.boxes.get(selector);
      if (!element || !from || !to || !from.width || !from.height || !to.width || !to.height) return;
      const d = delta(selector);
      const p = parent ? delta(parent) : { x: 0, y: 0 };
      const x = d.x - p.x;
      const y = d.y - p.y;
      const sx = stretch ? from.width / to.width : 1;
      const sy = stretch ? from.height / to.height : 1;
      if (Math.abs(x) < .5 && Math.abs(y) < .5 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01) return;
      play(element, [
        { transformOrigin: '0 0', transform: `translate(${x}px, ${y}px) scale(${sx}, ${sy})` },
        { transformOrigin: '0 0', transform: 'none' },
      ], ms);
    };

    try {
      play(row, [{ height: `${before.height}px` }, { height: `${after.height}px` }], duration);
      for (const selector of parentSelectors) move(selector);
      move('.queue-preview', '.upload-row-visual', true, opening ? timings.previewOpen : timings.previewClose);
      move('.upload-details-toggle', '.upload-row-visual');
      move('.pipeline-main', '.upload-info', true, timings.pipeline);
      move('.pipeline-steps', '.upload-info', true, timings.pipeline);
      const details = row.querySelector<HTMLElement>('.upload-row-details');
      if (details && opening) {
        play(details, [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], timings.reveal, timings.revealDelay);
        const labels = row.querySelector<HTMLElement>('.pipeline-stage-labels');
        if (labels) play(labels, [{ opacity: 0 }, { opacity: 1 }], timings.reveal, timings.revealDelay);
      } else if (details) {
        play(details, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], timings.exit);
      }

      // Live progress, content or viewport changes can invalidate the measured
      // target. Prefer the current intrinsic layout over a stale clipped box.
      if (typeof ResizeObserver !== 'undefined') {
        const observed = [row.querySelector<HTMLElement>('.upload-row-main'), opening ? details : null].filter((element): element is HTMLElement => element !== null);
        const sizes = observed.map(element => [element.offsetWidth, element.offsetHeight] as const);
        observer = new ResizeObserver(() => {
          if (observed.some((element, index) => Math.abs(element.offsetWidth - sizes[index]![0]) > 1 || Math.abs(element.offsetHeight - sizes[index]![1]) > 1)) cancelVisuals();
        });
        for (const element of observed) observer.observe(element);
      }
    } catch {
      cancelVisuals();
      settle();
      return;
    }

    // Both directions finish within the configured per-row lock. A bounded timer
    // also releases it if a browser cancels an animation or a frame is skipped.
    const timer = window.setTimeout(settle, uploadRowGuardMs());
    const onPreference = (event: MediaQueryListEvent) => {
      if (event.matches) { cancelVisuals(); settle(); }
    };
    media.addEventListener('change', onPreference);
    return () => {
      window.clearTimeout(timer);
      media.removeEventListener('change', onPreference);
      cancelVisuals();
    };
  }, [phase]);

  return { rowRef, expanded, moving, phase, detailsStyle, toggle };
}

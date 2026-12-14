import { disclosureGuardMs } from '../../core/motion.ts';
import { motionAllowed } from './motion.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** A lock for disclosure gestures only. Tabs must never use this lock. */
export function useDisclosureMotion(enabled: boolean, open: boolean) {
  const previousOpen=useRef(open);
  const locked = useRef(false);
  const timer = useRef<number | null>(null);
  const [moving, setMoving] = useState(false);
  const finish = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    locked.current = false;
    setMoving(false);
  }, []);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    locked.current = false;
  }, []);
  useEffect(() => {
    if (!moving) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => { if (media.matches || !enabled) finish(); };
    changed();
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, [enabled, moving, finish]);

  const start=useCallback(()=>{
    if(timer.current!==null)window.clearTimeout(timer.current);
    locked.current=true;
    setMoving(true);
    timer.current=window.setTimeout(finish,disclosureGuardMs());
  },[finish]);
  // Group controls and a live density default can also change open. Keep the
  // current DOM present for its close effect, but never defer the new state.
  const changed=previousOpen.current!==open;
  useLayoutEffect(()=>{
    if(previousOpen.current===open)return;
    previousOpen.current=open;
    if(enabled&&motionAllowed('disclosure'))start();else finish();
  },[open,enabled,start,finish]);
  const run = (action: () => void) => {
    const allowed=enabled&&motionAllowed('disclosure');
    if(locked.current&&allowed)return;
    if(allowed)start();else if(locked.current)finish();
    action();
  };
  return { moving: enabled && (moving || changed && motionAllowed('disclosure')), run };
}

/** One decorative indicator, following the controlled selection. CSS retargets
 * in-flight transitions; no action timer, queued selection, or network work.
 * Measure only on selection, item changes, and observed size changes. */
export function useTabIndicator(enabled: boolean, selected: string, items: readonly unknown[]) {
  const rootRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const update = useCallback(() => {
    const root = rootRef.current;
    const indicator = indicatorRef.current;
    if (!root || !indicator) return;
    const button = root.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!button || button.disabled || !button.offsetWidth || !button.offsetHeight) {
      delete root.dataset.indicatorReady;
      return;
    }
    // Both are direct children of the positioned group. Offset geometry does
    // not include transient CSS transforms on the indicator itself.
    const x = button.offsetLeft;
    const y = button.offsetTop;
    const width = button.offsetWidth;
    const height = button.offsetHeight;
    indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    indicator.style.width = `${width}px`;
    indicator.style.height = `${height}px`;
    root.dataset.indicatorReady = 'true';
  }, []);
  useLayoutEffect(() => {
    if (enabled) update();
    else if (rootRef.current) delete rootRef.current.dataset.indicatorReady;
  }, [enabled, selected, items, update]);
  useLayoutEffect(() => {
    if (!enabled || !rootRef.current) return;
    const root = rootRef.current;
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(root);
    for (const button of root.querySelectorAll('button')) observer.observe(button);
    return () => observer.disconnect();
  }, [enabled, items, update]);
  return { rootRef, indicatorRef };
}

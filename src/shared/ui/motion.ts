import { useSyncExternalStore } from 'react';
import { motionCssTokens, motionEnabled, motionFlags, motionKebab, type MotionEffect } from '../../core/motion.ts';
const preference = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const reduced = () => preference()?.matches ?? false;
function subscribePreference(notify: () => void): () => void {
  const media = preference();
  if (!media) return () => {};
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}
/** The code configuration is applied once at startup; system preferences remain live. */
export function motionAllowed(effect: MotionEffect): boolean {
  return motionEnabled(effect) && !reduced();
}
export function useMotionAllowed(effect: MotionEffect): boolean {
  const prefersReduced = useSyncExternalStore(subscribePreference, reduced, () => false);
  return motionEnabled(effect) && !prefersReduced;
}
export function installMotionTokens(root: HTMLElement): void {
  root.setAttribute('data-motion-enabled', String(motionFlags.enabled));
  for (const effect of Object.keys(motionFlags.effects) as MotionEffect[]) {
    root.setAttribute('data-motion-' + motionKebab(effect), String(motionEnabled(effect)));
  }
  for (const [name, value] of Object.entries(motionCssTokens())) root.style.setProperty(name, value);
}

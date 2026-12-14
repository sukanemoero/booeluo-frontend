import { motionCssTokens, motionEnabled, type MotionEffect } from '../../core/motion.ts';
/** All browser-side visual guards and WAAPI effects honor the same switches.
 * Reduced motion takes precedence over the build-time enabled defaults. */
export function motionAllowed(effect: MotionEffect): boolean {
  return motionEnabled(effect) && !(typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
export function installMotionTokens(root: HTMLElement): void {
  for (const [name, value] of Object.entries(motionCssTokens())) root.style.setProperty(name, value);
}

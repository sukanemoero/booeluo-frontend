/** Build-time frontend motion configuration. No browser preference persistence.
 * Change flags or timings here; CSS and JavaScript consume the same source.
 * Business request deduplication, authorization and operation locks are separate.
 */
export const motionFlags = {
  enabled: true,
  effects: {
    controls: true, page: true, drawer: true, disclosure: true, tabs: true,
    gallery: true, list: true, tooltip: true, jobProgress: true,
    uploadRow: true, uploadProgress: true, viewer: true, inspectorTab: true,
    inspectorCrop: true, annotation: true, mediaViewport: true, loading: true,
    workspace: true, reveal: true, resize: true, scrollbar: true, overlayControl: true,
  },
};
export type MotionEffect = keyof typeof motionFlags.effects;
export type MotionFlags = Readonly<{ enabled: boolean; effects: Readonly<Record<MotionEffect, boolean>> }>;
export function motionEnabled(effect: MotionEffect, flags: MotionFlags = motionFlags): boolean {
  return flags.enabled && flags.effects[effect];
}
/** Interaction policy is independent of visual duration and API request scheduling. */
export const motionPolicy = {
  controls: 'visual', page: 'visual', drawer: 'visual', disclosure: 'guarded', tabs: 'visual',
  gallery: 'visual', list: 'visual', tooltip: 'visual', jobProgress: 'visual',
  uploadRow: 'guarded', uploadProgress: 'visual', viewer: 'visual', inspectorTab: 'visual',
  inspectorCrop: 'visual', annotation: 'visual', mediaViewport: 'visual', loading: 'visual',
  workspace: 'guarded', reveal: 'visual', resize: 'visual', scrollbar: 'visual', overlayControl: 'visual',
} as const satisfies Record<MotionEffect, 'guarded' | 'visual'>;
export const motionTiming = {
  controls: { delay: 40, duration: 120, press: 80 },
  page: { delay: 0, duration: 140, minLoading: 150 },
  drawer: { delay: 20, duration: 200 },
  gallery: { delay: 30, duration: 180, placeholderDelay: 50, ratingFade: 120, stagger: 60, maxStagger: 240 },
  list: { delay: 40, duration: 180, reflow: 200 },
  tooltip: { delay: 350, duration: 120 },
  jobProgress: { delay: 40, duration: 160 },
  disclosure: { delay: 20, open: 280, close: 240, icon: 160, fade: 160, reveal: 180, revealDelay: 60, cooldown: 320 },
  tabs: { delay: 40, duration: 200 },
  uploadRow: { delay: 20, open: 280, close: 240, previewOpen: 260, previewClose: 240, pipeline: 220, reveal: 180, revealDelay: 60, exit: 160, icon: 160, cooldown: 320 },
  uploadProgress: { delay: 40, fill: 180, indeterminate: 1150, pipeline: 1050 },
  viewer: { delay: 20, fadeOut: 100, fadeIn: 140, close: 120, minLoading: 150 },
  inspectorTab: { delay: 150, duration: 180, distance: 8 },
  inspectorCrop: { delay: 20, duration: 200 },
  annotation: { settle: 150, shade: 120, enter: 100, stagger: 60, maxStagger: 240, exit: 120, restore: 180, dim: 90, dimDelay: 40 },
  mediaViewport: { delay: 20, transform: 220, reveal: 160 },
  loading: { delay: 60, duration: 750, skeleton: 1400, fadeIn: 70, fadeOut: 100, relay: 800, monogram: 800, focus: 850 },
  workspace: { delay: 20, duration: 280, panel: 180, cooldown: 320 },
  reveal: { settle: 80, maxWait: 300, delay: 20, duration: 180 },
  resize: { delay: 20, duration: 240 },
  scrollbar: { idle: 600, enter: 120, exit: 180 },
  overlayControl: { duration: 150 },
} as const satisfies Record<MotionEffect, Readonly<Record<string, number>>>;
/** Static presentation values stay in force even when animation is disabled. */
export const galleryAppearance = { imageInset: 5, ratingOpacity: 0.1, colors: { unknown: '#808080', general: '#86c96c', sensitive: '#238b57', questionable: '#eab308', explicit: '#ef4444' } } as const;
/** Reading time is independent of animation and reduced-motion preferences. */
export const noticeTiming = { toast: 4200 } as const;
/** Avoid layout animation of long/offscreen jumps or unbounded lists. */
export const motionLimits = { listRows: 48, listDistance: 320 } as const;
export const motionEasing = {
  standard: 'cubic-bezier(.2,.65,.35,1)',
  inspector: 'cubic-bezier(.2,.75,.25,1)',
  viewport: 'cubic-bezier(.2,.75,.2,1)',
  ease: 'ease', easeIn: 'ease-in', easeOut: 'ease-out', easeInOut: 'ease-in-out', linear: 'linear',
} as const;
/** Preserve the visual guard's minimum window but never release it before the
 * longest configured transition. These locks are per disclosure/row, not global. */
export function disclosureGuardMs(): number {
  const t = motionTiming.disclosure;
  return Math.max(t.cooldown, t.delay + Math.max(t.open, t.close, t.icon, t.fade), t.revealDelay + t.reveal);
}
export function uploadRowGuardMs(): number {
  const t = motionTiming.uploadRow;
  return Math.max(t.cooldown, t.delay + Math.max(t.open, t.close, t.previewOpen, t.previewClose, t.pipeline, t.exit), t.revealDelay + t.reveal);
}
export const motionKebab = (key: string) => key.replace(/[A-Z]/g, char => '-' + char.toLowerCase());
/** Resolve CSS times once at startup. Disabled effects get zero duration/delay;
 * infinite animations additionally get the name 'none'. Distance stays a JS value. */
export function motionCssTokens(flags: MotionFlags = motionFlags): Readonly<Record<string, string>> {
  const css: Record<string, string> = { '--motion-none': '0ms' };
  for (const [effect, timings] of Object.entries(motionTiming)) {
    const enabled = motionEnabled(effect as MotionEffect, flags);
    for (const [key, value] of Object.entries(timings)) {
      if (key === 'distance') continue;
      css['--motion-' + motionKebab(effect) + '-' + motionKebab(key)] = (enabled ? value : 0) + 'ms';
    }
  }
  for (const [key, value] of Object.entries(motionEasing)) css['--motion-easing-' + motionKebab(key)] = value;
  css['--gallery-image-inset'] = galleryAppearance.imageInset + 'px';
  css['--gallery-rating-opacity'] = String(galleryAppearance.ratingOpacity);
  for (const [rating,color] of Object.entries(galleryAppearance.colors)) css['--gallery-rating-'+rating] = color;
  css['--motion-loading-name'] = motionEnabled('loading', flags) ? 'rotate' : 'none';
  css['--motion-upload-progress-name'] = motionEnabled('uploadProgress', flags) ? 'upload-slide' : 'none';
  return css;
}

/** A visual batching deadline measured from primary readiness, independent
 * of read/decoder timeouts. Repeated task updates cannot extend the deadline. */
export function revealWaitMs(elapsed:number,pending:boolean):number {
  const t=motionTiming.reveal,remaining=Math.max(0,t.maxWait-Math.max(0,elapsed));
  return pending?remaining:Math.min(remaining,t.settle);
}
export function workspaceGuardMs():number{
  const t=motionTiming.workspace;
  return Math.max(t.cooldown,t.delay+t.duration,t.delay+t.panel);
}

/** Visual floor measured from selection, never added after the real read. */
export function minimumLoadingWaitMs(elapsed:number,minimum:number):number {
  return Math.max(0,minimum-Math.max(0,elapsed));
}
/** Reserve a presentation slot only for a ready thumbnail. A slow or failed
 * source cannot block another, and even a large ready burst has a hard cap. */
export function galleryStaggerWaitMs(now:number,previous:number|null):number {
  const t=motionTiming.gallery;
  return Math.min(t.maxStagger,Math.max(t.placeholderDelay,previous===null?0:previous+t.stagger-now));
}

/** A loader may stay mounted for its visual exit, never as a busy/permission
 * gate. A different scope or disabled motion discards the old exit. */
export type LoadingPresencePhase = 'enter' | 'exit' | 'hidden';
export function loadingPresencePhase(pending:boolean,sameScopeRetained:boolean,animate:boolean):LoadingPresencePhase {
  return pending?'enter':animate&&sameScopeRetained?'exit':'hidden';
}

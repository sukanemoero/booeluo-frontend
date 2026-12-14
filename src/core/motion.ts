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
  page: { delay: 40, duration: 180 },
  drawer: { delay: 20, duration: 200 },
  gallery: { delay: 30, duration: 180 },
  list: { delay: 40, duration: 180, reflow: 200 },
  tooltip: { delay: 350, duration: 120 },
  jobProgress: { delay: 40, duration: 160 },
  disclosure: { delay: 20, open: 280, close: 240, icon: 160, fade: 160, reveal: 180, revealDelay: 60, cooldown: 320 },
  tabs: { delay: 40, duration: 200 },
  uploadRow: { delay: 20, open: 280, close: 240, previewOpen: 260, previewClose: 240, pipeline: 220, reveal: 180, revealDelay: 60, exit: 160, icon: 160, cooldown: 320 },
  uploadProgress: { delay: 40, fill: 180, indeterminate: 1150, pipeline: 1050 },
  viewer: { delay: 20, fadeOut: 120, fadeIn: 180, close: 150 },
  inspectorTab: { delay: 150, duration: 180, distance: 8 },
  inspectorCrop: { delay: 20, duration: 200 },
  annotation: { settle: 150, shade: 120, enter: 100, stagger: 60, maxStagger: 240, exit: 120, restore: 180, dim: 90, dimDelay: 40 },
  mediaViewport: { delay: 20, transform: 220, reveal: 160 },
  loading: { delay: 120, duration: 1000 },
  workspace: { delay: 20, duration: 280, panel: 180, cooldown: 320, fitOverlap: 40 },
  reveal: { settle: 80, maxWait: 300, delay: 20, duration: 180 },
  resize: { delay: 20, duration: 240 },
  scrollbar: { idle: 600, enter: 120, exit: 180 },
  overlayControl: { duration: 150 },
} as const satisfies Record<MotionEffect, Readonly<Record<string, number>>>;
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

/** Bounded Fit preparation before a guarded pane transition. The usual path
 * advances on actual animation completion; the deadline is only a fallback. */
export function workspaceFitDeadlineMs():number{
  const t=motionTiming.mediaViewport;
  return Math.max(workspaceGuardMs(),t.delay+t.transform);
}

/** Start the layout early enough that its delay elapses with the requested
 * small Fit tail still running. A zero overlap retains completion ordering. */
export function workspaceFitLeadMs():number{
  const t=motionTiming.workspace,fit=motionTiming.mediaViewport;
  return t.fitOverlap>0?Math.min(fit.transform,t.delay+t.fitOverlap):0;
}

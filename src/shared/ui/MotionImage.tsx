import type { ComponentPropsWithoutRef } from 'react';
import { motionEnabled } from '../../core/motion.ts';

/** The caller owns media authorization and failure handling. The actual img is
 * mounted only when the caller permits it; a new source never keeps old pixels
 * around for an exit effect. No extra request, decode or per-image state. */
export function MotionImage({ src, onLoad, ...props }: ComponentPropsWithoutRef<'img'>) {
  return <img {...props} key={src} src={src} onLoad={event => {
    if (motionEnabled('gallery')) event.currentTarget.dataset.motionReady = 'true';
    onLoad?.(event);
  }} />;
}

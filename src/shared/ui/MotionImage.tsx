import type { ComponentPropsWithoutRef } from 'react';
import { motionAllowed } from './motion.ts';

/** The caller owns media authorization and failure handling. The actual img is
 * mounted only when the caller permits it; a new source never keeps old pixels
 * around for an exit effect. No extra request, decode or per-image state. */
export function MotionImage({ src, onLoad, onAnimationEnd, ...props }: ComponentPropsWithoutRef<'img'>) {
  return <img {...props} key={src} src={src} onLoad={event => {
    if (!event.currentTarget.dataset.motionSeen) {
      event.currentTarget.dataset.motionSeen = 'true';
      if (motionAllowed('gallery')) event.currentTarget.dataset.motionReady = 'true';
    }
    onLoad?.(event);
  }} onAnimationEnd={event=>{
    if(event.animationName==='motion-image-enter')delete event.currentTarget.dataset.motionReady;
    onAnimationEnd?.(event);
  }} />;
}

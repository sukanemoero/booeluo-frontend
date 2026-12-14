// Visual scheduling only: no navigation, data read or selection is gated.
import { motionTiming } from './motion.ts';
export const annotationMotion = motionTiming.annotation;
export const annotationDelay=(index:number,needsShade:boolean)=>(needsShade?annotationMotion.shade:0)+Math.min(Math.max(0,index)*annotationMotion.stagger,annotationMotion.maxStagger);

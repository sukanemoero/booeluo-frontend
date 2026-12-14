/** Presentation timings. Selection and layout never wait for these. */
import { motionTiming, motionEasing } from './motion.ts';
export const inspectorMotion={tabDelay:motionTiming.inspectorTab.delay,tabDuration:motionTiming.inspectorTab.duration,tabDistance:motionTiming.inspectorTab.distance,cropDuration:motionTiming.inspectorCrop.duration,easing:motionEasing.inspector} as const;

export function adjacentInspectorTab<T extends string>(tabs:readonly T[],current:string,key:string):T|null{
  const i=tabs.findIndex(tab=>tab===current);
  if(i<0)return null;
  if(key==='ArrowLeft')return tabs[Math.max(0,i-1)]??null;
  if(key==='ArrowRight')return tabs[Math.min(tabs.length-1,i+1)]??null;
  if(key==='Home')return tabs[0]??null;
  if(key==='End')return tabs[tabs.length-1]??null;
  return null;
}
export function inspectorSlideOffset(tabs:readonly string[],from:string,to:string):number{
  const a=tabs.indexOf(from),b=tabs.indexOf(to);
  return a<0||b<0?0:Math.sign(b-a)*inspectorMotion.tabDistance;
}

type PreviewRect=Readonly<{x:number;y:number;width:number;height:number}>;
/** Uniform scaling preserves the crop's aspect ratio. No width/height
 * interpolation, duplicate canvas, or per-frame layout measurement. */
export function cropPreviewFlip(from:PreviewRect,to:PreviewRect):{x:number;y:number;scale:number}|null{
  if(![from.x,from.y,from.width,from.height,to.x,to.y,to.width,to.height].every(Number.isFinite)
    ||Math.min(from.width,from.height,to.width,to.height)<1)return null;
  const scale=Math.min(from.width/to.width,from.height/to.height);
  if(scale<.05||scale>20)return null;
  const x=from.x+from.width/2-to.x-to.width/2,y=from.y+from.height/2-to.y-to.height/2;
  if(Math.abs(scale-1)<.001&&Math.abs(x)<.5&&Math.abs(y)<.5)return null;
  return {x,y,scale};
}

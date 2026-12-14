/** View coordinates are CSS pixels relative to the center of the fitted image. */
export type Size=Readonly<{width:number;height:number}>;
export type Point=Readonly<{x:number;y:number}>;
export type MediaView=Readonly<{zoom:number;x:number;y:number}>;
export const fitView:MediaView={zoom:1,x:0,y:0};

export function containSize(viewport:Size,image:Size):Size|null{
  if(![viewport.width,viewport.height,image.width,image.height].every(n=>Number.isFinite(n)&&n>0))return null;
  const scale=Math.min(viewport.width/image.width,viewport.height/image.height);
  return {width:image.width*scale,height:image.height*scale};
}
export function pixelZoom(fitted:Size,image:Size){
  return image.width/fitted.width;
}
export function zoomRange(fitted:Size,image:Size){
  const actual=pixelZoom(fitted,image);
  return {min:Math.min(1,actual),max:Math.max(8,actual)};
}
export function boundView(view:MediaView,viewport:Size,fitted:Size):MediaView{
  if(!Number.isFinite(view.zoom)||view.zoom<=0)return fitView;
  const x=Math.max(0,(fitted.width*view.zoom-viewport.width)/2);
  const y=Math.max(0,(fitted.height*view.zoom-viewport.height)/2);
  return {zoom:view.zoom,x:Math.max(-x,Math.min(x,Number.isFinite(view.x)?view.x:0)),y:Math.max(-y,Math.min(y,Number.isFinite(view.y)?view.y:0))};
}
/** The anchor stays under the pointer unless an image edge requires clamping. */
export function zoomAt(view:MediaView,zoom:number,anchor:Point,viewport:Size,fitted:Size):MediaView{
  if(!Number.isFinite(zoom)||zoom<=0)return boundView(view,viewport,fitted);
  const ratio=zoom/view.zoom;
  return boundView({zoom,x:anchor.x-(anchor.x-view.x)*ratio,y:anchor.y-(anchor.y-view.y)*ratio},viewport,fitted);
}

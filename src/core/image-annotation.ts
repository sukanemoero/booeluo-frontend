/** Coordinates are in the verified EXIF-oriented original, not a sample. */
export type PixelBox=Readonly<{x:number;y:number;w:number;h:number}>;
export type ImageDimensions=Readonly<{width:number;height:number}>;
export const annotationColors=['#76aaff','#edb75f','#66c9a4','#c698f0','#ed8e9a','#71c9e0','#c4c977','#f2a17a'] as const;
export const annotationColor=(index:number)=>annotationColors[index%annotationColors.length]!;
export function validAnnotationBox(size:ImageDimensions,box:PixelBox){
  return Number.isSafeInteger(size.width)&&Number.isSafeInteger(size.height)&&size.width>0&&size.height>0&&
    [box.x,box.y,box.w,box.h].every(Number.isSafeInteger)&&box.x>=0&&box.y>=0&&box.w>0&&box.h>0&&box.x<=size.width-box.w&&box.y<=size.height-box.h;
}
export function normalizedSubjectBox(edges:readonly number[]|null,size:ImageDimensions):PixelBox|null{
  if(!edges||edges.length!==4||!edges.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000))return null;
  const [x1,y1,x2,y2]=edges as readonly [number,number,number,number];
  if(x1>=x2||y1>=y2)return null;
  const x=Math.floor(x1*size.width/1000),y=Math.floor(y1*size.height/1000);
  const box={x,y,w:Math.ceil(x2*size.width/1000)-x,h:Math.ceil(y2*size.height/1000)-y};
  return validAnnotationBox(size,box)?box:null;
}
export function annotationPercent(size:ImageDimensions,box:PixelBox){
  return validAnnotationBox(size,box)?{left:box.x/size.width*100+'%',top:box.y/size.height*100+'%',width:box.w/size.width*100+'%',height:box.h/size.height*100+'%'}:null;
}

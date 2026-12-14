// Visual scheduling only: no navigation, data read or selection is gated.
export const annotationMotion={settle:150,shade:120,enter:100,stagger:25,maxStagger:100,exit:120,restore:180} as const;
export const annotationDelay=(index:number,needsShade:boolean)=>(needsShade?annotationMotion.shade:0)+Math.min(Math.max(0,index)*annotationMotion.stagger,annotationMotion.maxStagger);

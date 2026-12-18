import './image-zoom.css';

type ZoomRange=Readonly<{min:number;max:number;value:number;onChange:(value:number)=>void}>;

/** Shared view-only controls. Detail uses an exact percentage slider;
 * the floating preview keeps the compact three-button variant. */
export function ImageZoomControls({label,enabled,canDecrease,canIncrease,onDecrease,onIncrease,onFit,range}:{
  label:string;enabled:boolean;canDecrease:boolean;canIncrease:boolean;
  onDecrease:()=>void;onIncrease:()=>void;onFit:()=>void;range?:ZoomRange;
}){
  const decrease=<button type="button" className="button small-button media-zoom-step" aria-label="縮小圖片" title="縮小圖片" disabled={!enabled||!canDecrease} onClick={onDecrease}>−</button>;
  const increase=<button type="button" className="button small-button media-zoom-step" aria-label="放大圖片" title="放大圖片" disabled={!enabled||!canIncrease} onClick={onIncrease}>+</button>;
  const fit=<button type="button" className="button small-button media-zoom-value" aria-label="適應視窗" title="適應視窗（重設縮放）" disabled={!enabled} onClick={onFit}><span aria-live="polite">{label}</span></button>;
  return <div className={'media-zoom-group'+(range?' has-range':'')} role="group" aria-label="圖片縮放控制">
    {decrease}
    {range?<><input type="range" className="media-zoom-range" aria-label="圖片縮放比例" aria-valuetext={range.value+'% Fit'} disabled={!enabled} min={range.min} max={range.max} step={1} value={range.value} onChange={event=>range.onChange(event.currentTarget.valueAsNumber)}/>{increase}{fit}</>:<>{fit}{increase}</>}
  </div>;
}

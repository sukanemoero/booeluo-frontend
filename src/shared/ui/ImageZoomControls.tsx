import './image-zoom.css';

/** Shared compact view-only zoom. The middle button always means Fit,
 * not original-pixel sizing, and never requests the original to enlarge a sample. */
export function ImageZoomControls({label,enabled,canDecrease,canIncrease,onDecrease,onIncrease,onFit}:{
  label:string;enabled:boolean;canDecrease:boolean;canIncrease:boolean;
  onDecrease:()=>void;onIncrease:()=>void;onFit:()=>void;
}){
  return <div className="media-zoom-group" role="group" aria-label="圖片縮放控制">
    <button type="button" className="button small-button media-zoom-step" aria-label="縮小圖片" title="縮小圖片" disabled={!enabled||!canDecrease} onClick={onDecrease}>−</button>
    <button type="button" className="button small-button media-zoom-value" aria-label="適應視窗" title="適應視窗（重設縮放）" disabled={!enabled} onClick={onFit}><span aria-live="polite">{label}</span></button>
    <button type="button" className="button small-button media-zoom-step" aria-label="放大圖片" title="放大圖片" disabled={!enabled||!canIncrease} onClick={onIncrease}>+</button>
  </div>;
}

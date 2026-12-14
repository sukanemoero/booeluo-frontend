import type { JobProgress } from '../../core/processing.ts';
import { jobProgressModel } from '../../core/job-progress.ts';
import './job-progress.css';
export function JobProgressBar({progress,stale=false}:{progress:JobProgress|null;stale?:boolean}){
  const data=jobProgressModel(progress);
  if(!data)return <p className="small muted">尚未取得可信的工作步驟進度。</p>;
  const text=data.segments.map(s=>s.label+' '+s.count).join(' · ');
  return <div className="job-progress-block" data-testid="job-progress" aria-label="已知工作步驟統計">
    {data.known>0&&<div className="job-progress-track" role="img" aria-label={text}>{data.segments.map(s=><span key={s.key} data-state={s.key} style={{flexGrow:s.count}} title={s.label+' '+s.count}/>)}</div>}
    <div className="job-progress-caption small"><span>{text||'尚無已知步驟'}</span><span>{data.completed}/{data.known} 已終止{!data.expansionFinal?' · 仍可能展開分支':''}{stale?' · 更新中':''}</span></div>
    <span className="muted small">工作步驟狀態，非模型推論百分比或剩餘時間。</span>
  </div>;
}

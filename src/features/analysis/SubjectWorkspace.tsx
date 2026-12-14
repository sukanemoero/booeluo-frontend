import { useMemo } from 'react';
import { annotationColor,normalizedSubjectBox,type ImageDimensions } from '../../core/image-annotation.ts';
import { AnnotationSelect,AnnotationCropSelect,usePublishAnnotation,type AnnotationItem,type AnnotationLayer } from '../../shared/ui/ImageAnnotation.tsx';
import { TechnicalDetails,PropertyList } from '../../shared/ui/Information.tsx';
import type { AssetSummary } from './evidence-model.ts';
import type { SnapshotContent } from './snapshot-model.ts';
import { FacetRows,ProvenanceDetails } from './ImageUnderstanding.tsx';
import { subjectDimensions,subjectPosition } from './understanding-presentation.ts';
import { CropPreview,useRegionCropSource } from './RegionCrop.tsx';
import { validRegionGeometry,verifiedOriginal } from './region-crop.ts';

function originalSize(asset:AssetSummary,revision:number):ImageDimensions|null{
  const measured=asset.measurements.filter(m=>m.revision===revision&&m.width!==null&&m.height!==null);
  const first=measured[0];
  if(!first||first.width===null||first.height===null||!measured.every(m=>m.width===first.width&&m.height===first.height))return null;
  const size={width:first.width,height:first.height};
  return validRegionGeometry(size,{x:0,y:0,w:size.width,h:size.height})?size:null;
}
export function SubjectWorkspace({asset,revision,content}:{asset:AssetSummary;revision:number;content:SnapshotContent|null}){
  const size=useMemo(()=>originalSize(asset,revision),[asset,revision]);
  const classifications=content?.classifications??null;
  const items=useMemo(()=>{
    let index=0;
    return (classifications??[]).flatMap((c,group)=>(c.understanding?.subjects??[]).map(subject=>{
      // The backend's vision model classification uses the verified whole-image
      // derivative, not a region crop. Legacy observations without its artifact
      // reference cannot be projected onto the original.
      const box=size&&c.sourceKind==='model'&&c.understanding?.subjectInputArtifactId?normalizedSubjectBox(subject.box,size):null;
      return {key:c.observationId+':'+group+':'+subject.id,label:(classifications?.length??0)>1?'來源 '+(group+1)+' · '+subject.id:subject.id,color:annotationColor(index++),box,group,subject};
    }));
  },[classifications,size]);
  const url=items.some(i=>i.box)?verifiedOriginal(asset,revision):null;
  const source=useRegionCropSource(url);
  const decoded=source.state.kind==='ready'?source.state.image:null;
  const layer=useMemo<AnnotationLayer|null>(()=>url&&size&&decoded&&decoded.naturalWidth===size.width&&decoded.naturalHeight===size.height?{mode:'subjects',source:url,size,items:items.flatMap(i=>i.box?[{key:i.key,label:i.label,color:i.color,box:i.box} satisfies AnnotationItem]:[])}:null,[url,size,decoded,items]);
  usePublishAnnotation(layer);
  return <section className="inspector-stack" data-testid="subject-workspace"><div className="inspector-heading"><h3>個別主體與關係</h3><span className="small muted">{items.length} 筆提議</span></div>
    {items.length===0&&<p>尚未回報主體分析。</p>}
    {items.length>0&&!layer&&<p className="muted small">只有來源及原圖尺寸已核對的主體提議可標記／裁切。</p>}
    {source.state.kind==='error'&&<button type="button" className="button small-button" onClick={source.retry}>重試原圖</button>}
    {(classifications??[]).map((c,group)=>c.understanding&&<section key={c.observationId+':'+group} className="inspector-stack image-result-group">
      <div className="inspector-heading"><h4>主體來源{(classifications?.length??0)>1?' '+(group+1):''}</h4><span className="small muted">{c.understanding.coverage??'未提供'}</span></div>
      {items.filter(i=>i.group===group).map(item=><article key={item.key} className="inspector-stack image-result-group" data-annotation-key={item.key}>
        <div className="annotation-result-row">
          <div className="annotation-crop-column">{size&&item.box?<AnnotationCropSelect item={item}><CropPreview size={size} box={item.box} source={source} label={item.label}/></AnnotationCropSelect>:<div className="annotation-missing-preview small muted">{subjectPosition(item.subject.box)?'位置尚未核對':'未定位'}</div>}</div>
          <div className="annotation-row-details inspector-stack"><AnnotationSelect item={item}>{item.label} · {item.subject.kind}</AnnotationSelect>{subjectPosition(item.subject.box)&&item.subject.box&&<small className="annotation-coordinates" data-testid="subject-coordinates" title="模型正規化位置提議，非原圖像素">{item.subject.box.slice(0,2).join(', ')} → {item.subject.box.slice(2).join(', ')} · 0–1000</small>}</div>
        </div>
        <FacetRows facets={item.subject.facets} expected={subjectDimensions}/>
      </article>)}
      {c.understanding.relations.length>0&&<section className="inspector-stack"><h4>主體關係</h4><ul className="inspector-rows">{c.understanding.relations.map((r,i)=><li key={i}>{r.from} → {r.kind} → {r.to}</li>)}</ul></section>}
      <TechnicalDetails title="主體分析版本"><PropertyList items={[[ 'Taxonomy',c.understanding.subjectTaxonomy??'未提供' ],['Input artifact',c.understanding.subjectInputArtifactId??'未提供']]}/></TechnicalDetails>
      <ProvenanceDetails source={c}/>
    </section>)}
    <p className="small muted">主體位置為模型提議，並非精確偵測或已確認身分。主體 ID 只在各來源 Observation 內有效。</p>
  </section>;
}

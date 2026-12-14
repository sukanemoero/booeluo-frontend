/** Keep distances and fingerprint measurements separate; never infer a percentage. */
export type RelationshipScore =
  | Readonly<{kind:'distance';space:string;metric:string|null;distance:number;maxDistance:number|null;rank:number|null}>
  | Readonly<{kind:'fingerprint';hamming:number|null;rgbError:number|null}>;
const finite=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)?v:null;
const nonnegative=(v:unknown):number|null=>{const n=finite(v);return n!==null&&n>=0?n:null;};
export function relationshipScore(algorithm:string,value:unknown):RelationshipScore|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const e=value as Record<string,unknown>;
  const prefix='visual-embedding:';
  if(algorithm.startsWith(prefix)){
    const space=algorithm.slice(prefix.length),distance=finite(e.raw_score);
    if(!space||e.score_kind!=='distance'||distance===null)return null;
    if(typeof e.space_id==='string'&&e.space_id!==space)return null;
    const metric=typeof e.metric==='string'&&['cosine','l2','inner_product'].includes(e.metric)?e.metric:null;
    const r=nonnegative(e.rank),rank=r!==null&&Number.isSafeInteger(r)?r:null;
    if(metric==='cosine'&&(distance<0||distance>2)||metric==='l2'&&distance<0)return null;
    return {kind:'distance',space,metric,distance,maxDistance:finite(e.max_distance),rank};
  }
  const hamming=nonnegative(e.hamming_distance),rgbError=nonnegative(e.mean_absolute_rgb_error);
  return hamming!==null||rgbError!==null?{kind:'fingerprint',hamming,rgbError}:null;
}
export function relationshipWithinLimit(score:RelationshipScore|null|undefined){
  return score?.kind!=='distance'||score.maxDistance===null||score.distance<=score.maxDistance;
}
const compact=(n:number)=>String(Number(n.toPrecision(5)));
export function relationshipScoreText(score:RelationshipScore){
  if(score.kind==='distance')return '距離 '+compact(score.distance);
  return [score.hamming!==null?'Hamming '+compact(score.hamming):'',score.rgbError!==null?'RGB 誤差 '+compact(score.rgbError):''].filter(Boolean).join(' · ');
}

import { AppError } from './errors.ts';
export type KnowledgeSpace=Readonly<{id:string;scopes:readonly ('full'|'region'|'text'|'enriched')[]}>;
export function requireSpace(spaces:readonly KnowledgeSpace[],id:string):KnowledgeSpace {
  const space=spaces.find(s=>s.id===id);
  if(!space)throw new AppError('validation','向量空間未出現在目前後端目錄。');
  return space;
}

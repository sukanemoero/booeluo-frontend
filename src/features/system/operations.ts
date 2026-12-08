import type { RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import type { WritableJsonClient } from '../../infrastructure/http/client.ts';
import { array, record, uuid } from '../../infrastructure/http/client.ts';
import { mapAIOverview, mapIncident, mapProposal, mapProposalPage, mapProviderUsage, mapStorageOverview, mapVectorCatalog, mapWorkerOverview, mapWritebackSettings, mapWritebackStatus, usageWindows, proposalStates } from './operations-model.ts';
import type { AIOverview, Incident, Proposal, ProposalState, ProviderUsage, StorageOverview, UsageWindow, VectorCatalog, WorkerOverview, WritebackStatus } from './operations-model.ts';

export interface OperationsAPI {
  readAI(context?:RequestContext):Promise<AIOverview>;
  readSpaces(context?:RequestContext):Promise<VectorCatalog>;
  readUsage(window:UsageWindow,context?:RequestContext):Promise<ProviderUsage>;
  readStorage(context?:RequestContext):Promise<StorageOverview>;
  readWorkers(context?:RequestContext):Promise<WorkerOverview>;
  readAdminWrites(context?:RequestContext):Promise<boolean>;
  readWriteback(context?:RequestContext):Promise<WritebackStatus>;
  listProposals(state:ProposalState|'all',after:string|null,context?:RequestContext):Promise<{items:Proposal[];nextAfter:string|null}>;
  listIncidents(open:boolean,context?:RequestContext):Promise<Incident[]>;
  setWriteback(expectedRevision:number,enabled:boolean,confirmed:boolean,context?:RequestContext):Promise<void>;
  decideProposal(proposal:Proposal,action:'approve'|'reject',note:string,confirmed:boolean,context?:RequestContext):Promise<void>;
  resolveIncident(incident:Incident,note:string,confirmed:boolean,context?:RequestContext):Promise<void>;
}
function conflict():never {throw new AppError('conflict','狀態已變更，請重新讀取再決定。');}
function unknown():never {throw new AppError('acceptance_unknown','操作可能已受理；先重新讀取後端紀錄，不會自動重送。');}
function checkedNote(note:string,required=false):string {
  const value=note.trim();if((required&&!value)||new TextEncoder().encode(value).length>512||/[\u0000-\u001f\u007f]/.test(value))throw new AppError('validation','備註須為單行，最多 512 bytes。');return value;
}
/** Gateway authorization is server-side. The diagnostic flag only permits an attempt, not authority. */
export function createLiveOperationsAPI(http:WritableJsonClient):OperationsAPI {
  const readAdminWrites=async(ctx?:RequestContext)=>record(await http.get('/v1/frontend/diagnostics',undefined,ctx)).admin_writes_enabled===true;
  const readWriteback=async(ctx?:RequestContext)=>mapWritebackStatus(await http.get('/v1/writeback/status',undefined,ctx));
  const listIncidents=async(open:boolean,ctx?:RequestContext)=>array(record(await http.get('/v1/writeback/incidents',{open:open?'true':'false',limit:100},ctx)).items).map(mapIncident);
  async function authorize(confirmed:boolean,ctx?:RequestContext) {
    if(!confirmed)throw new AppError('validation','請先明確確認此操作。');
    if(!(await readAdminWrites(ctx)))throw new AppError('forbidden','本機管理寫入尚未啟用。');
  }
  return {
    readAI:async ctx=>mapAIOverview(await http.get('/v1/system/ai',undefined,ctx)),
    readSpaces:async ctx=>mapVectorCatalog(await http.get('/v1/search/spaces',undefined,ctx)),
    async readUsage(window,ctx){if(!usageWindows.includes(window))throw new AppError('validation','無效的統計期間。');return mapProviderUsage(await http.get('/v1/system/providers',{window},ctx),window);},
    readStorage:async ctx=>mapStorageOverview(await http.get('/v1/system/storage',undefined,ctx)),
    readWorkers:async ctx=>mapWorkerOverview(await http.get('/v1/workers',undefined,ctx)),
    readAdminWrites,readWriteback,listIncidents,
    async listProposals(state,after,ctx){
      if(state!=='all'&&!proposalStates.includes(state))throw new AppError('validation','無效的提案狀態。');
      return mapProposalPage(await http.get('/v1/writeback/proposals',{state:state==='all'?undefined:state,after:after?uuid(after):undefined,limit:50},ctx));
    },
    async setWriteback(expectedRevision,enabled,confirmed,ctx){
      await authorize(confirmed,ctx);
      const before=await readWriteback(ctx);
      if(before.revision!==expectedRevision||before.enabled===enabled)return conflict();
      const raw=await http.patch('/v1/writeback/settings',{enabled},ctx);
      try{const after=mapWritebackSettings(raw);if(after.enabled!==enabled||after.revision<=expectedRevision)return unknown();}catch{return unknown();}
    },
    async decideProposal(proposal,action,note,confirmed,ctx){
      if(action!=='approve'&&action!=='reject')throw new AppError('validation','無效的提案操作。');
      const message=checkedNote(note);await authorize(confirmed,ctx);
      const path=`/v1/writeback/proposals/${uuid(proposal.id)}`;
      const before=mapProposal(await http.get(path,undefined,ctx));
      // Decisions use the exact displayed intent; the server is the transition authority.
      if(before.state!=='proposed'||JSON.stringify(before)!==JSON.stringify(proposal))return conflict();
      const raw=await http.post(`${path}/${action}`,{note:message},ctx);
      try{const after=mapProposal(raw);if(after.id!==proposal.id||after.state!==(action==='approve'?'approved':'rejected'))return unknown();}catch{return unknown();}
    },
    async resolveIncident(incident,note,confirmed,ctx){
      const message=checkedNote(note,true);await authorize(confirmed,ctx);
      const current=(await listIncidents(true,ctx)).find(i=>i.id===incident.id);
      if(!current||current.state!=='open'||JSON.stringify(current)!==JSON.stringify(incident))return conflict();
      const raw=await http.post(`/v1/writeback/incidents/${uuid(incident.id)}/resolve`,{note:message},ctx);
      try{const after=mapIncident(raw);if(after.id!==incident.id||after.state!=='resolved')return unknown();}catch{return unknown();}
    },
  };
}

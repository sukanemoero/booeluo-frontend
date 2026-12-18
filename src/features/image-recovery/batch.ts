import type { Job } from '../jobs/index.ts';
import type { Processing,RecoveryIntent } from './live.ts';
import { checkIntent } from './model.ts';

export type BatchUpdate={intent:RecoveryIntent;state:'skipped'|'accepted'|'succeeded'|'stopped';message:string;jobId?:string};
type Ports={
  read:()=>Promise<Processing>;submit:(intent:RecoveryIntent)=>Promise<Job>;
  job:(id:string)=>Promise<Job>;pause:()=>Promise<void>;pending:()=>boolean;
};
/** One active repair per asset. Only advance after an observed successful terminal job. */
export async function runRepairBatch(intents:readonly RecoveryIntent[],ports:Ports,signal:AbortSignal,onUpdate:(update:BatchUpdate)=>void,maxPolls=30){
  const emit=(update:BatchUpdate)=>{if(!signal.aborted)onUpdate(update);};
  for(const intent of intents){
    if(signal.aborted||ports.pending())return;
    let accepted:Job|null=null;
    try{
      const current=await ports.read();
      if(signal.aborted)return;
      if(current.assetId!==intent.assetId||current.revision!==intent.revision||current.generation!==intent.generation||current.busy||current.blocked||current.storage!=='stored'){
        emit({intent,state:'stopped',message:'圖片狀態或版本已變更；未送出後續項目。'});return;
      }
      const reason=checkIntent(current,intent);
      if(reason){emit({intent,state:'skipped',message:reason});continue;}
      accepted=await ports.submit(intent);
      emit({intent,state:'accepted',message:'已受理，等待實際完成',jobId:accepted.id});
      if(signal.aborted)return;
      let observed=accepted;
      for(let poll=0;!['succeeded','failed','canceled','superseded'].includes(observed.state)&&poll<maxPolls;poll++){
        await ports.pause();if(signal.aborted)return;
        observed=await ports.job(accepted.id);if(signal.aborted)return;
        if(observed.id!==accepted.id||observed.assetId!==intent.assetId||observed.revision!==intent.revision)throw Error('修復工作識別不符');
      }
      if(observed.state!=='succeeded'||observed.partial||observed.outcome==='partial'||observed.aiState==='partial'){
        emit({intent,state:'stopped',message:'修復未確認全部成功；停止後續提交，請核對此工作。',jobId:accepted.id});return;
      }
      emit({intent,state:'succeeded',message:'修復工作已完成',jobId:accepted.id});
    }catch{
      emit({intent,state:'stopped',message:'提交或查詢失敗／結果未知；停止後續提交，請重新查證。',...(accepted?{jobId:accepted.id}:{})});return;
    }
  }
}

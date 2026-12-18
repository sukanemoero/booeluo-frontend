import type { RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { record, type HttpClient } from './client.ts';
export async function requireAdminWrite(http:HttpClient,ctx?:RequestContext):Promise<void> {
  if(record(await http.get('/v1/frontend/diagnostics',undefined,ctx)).admin_writes_enabled!==true)throw new AppError('forbidden','本機管理寫入尚未啟用。');
}

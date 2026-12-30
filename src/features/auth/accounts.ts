import { array, bool, integer, invalidResponse, record, string, type WritableJsonClient } from '../../infrastructure/http/client.ts';

function id(raw: unknown) {
  const n = integer(raw);
  return n > 0 ? n : invalidResponse();
}
function member(raw: unknown) {
  const r = record(raw);
  return { userId: id(r.user_id), name: string(r.name ?? '') };
}
function group(raw: unknown) {
  const r = record(raw);
  return { id: id(r.id), name: string(r.name) };
}
function account(raw: unknown) {
  const r = record(raw);
  // Never retain the admin response's identity-provider records.
  return { ...member(r), admin: bool(r.is_admin), state: string(r.state), level: r.level == null ? null : integer(r.level) };
}
function page<T>(raw: unknown, map: (raw: unknown) => T, after?: string) {
  const r = record(raw);
  const next = r.next == null ? null : string(r.next);
  if (next !== null && (!/^[1-9][0-9]{0,18}$/.test(next) || BigInt(next) <= BigInt(after ?? '0'))) return invalidResponse();
  return { items: array(r.items).map(map), next };
}
export function createAccountAPI(http: WritableJsonClient) {
  const base = '/core/v1/admin';
  return {
    async me(signal: AbortSignal) {
      const r = record(await http.get('/core/v1/me', undefined, { signal }));
      return { ...account({ ...r, state: r.account_state }), groups: array(r.groups).map(group) };
    },
    async accounts(signal: AbortSignal, after?: string) {
      return page(await http.get(base + '/accounts', { after }, { signal }), account, after);
    },
    async groups(signal: AbortSignal, after?: string) {
      return page(await http.get(base + '/groups', { after }, { signal }), raw =>
        ({ ...group(raw), members: array(record(raw).members).map(member) }), after);
    },
    async suspend(actor: number, user: number, suspend: boolean, signal: AbortSignal) {
      if (id(actor) === id(user)) return invalidResponse();
      const path = base + '/accounts/' + user + (suspend ? '/suspend' : '/reactivate');
      const r = record(await http.post(path, {}, { signal }));
      if (r.user_id !== user || r.state !== (suspend ? 'suspended' : 'active')) return invalidResponse();
    },
    async createGroup(name: string, signal: AbortSignal) {
      if (!name.trim() || name.trim() !== name || new TextEncoder().encode(name).length > 80) return invalidResponse();
      const created = group(await http.post(base + '/groups', { name }, { signal }));
      if (created.name !== name) return invalidResponse();
    },
    async membership(groupId: number, user: number, add: boolean, signal: AbortSignal) {
      const path = base + '/groups/' + id(groupId) + '/members';
      const r = record(add ? await http.post(path, { user_id: id(user) }, { signal })
        : await http.delete(path + '/' + id(user), { signal }));
      if (r.group_id !== groupId || r.user_id !== user || (!add && r.removed !== true)) return invalidResponse();
    },
  };
}
export type AccountAPI = ReturnType<typeof createAccountAPI>;

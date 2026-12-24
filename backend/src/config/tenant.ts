import { AsyncLocalStorage } from 'async_hooks';
import { Prisma } from '@prisma/client';

const store = new AsyncLocalStorage<string>();

export const companyId = (): string => {
  const id = store.getStore();
  if (!id) throw new Error('No company selected for this database query');
  return id;
};
export const runAs = <T>(id: string, fn: () => T): T => {
  if (!id) throw new Error('Record has no company');
  return store.run(id, fn);
};
const SHARED = new Set(['Role', 'Permission', 'Session', 'PasswordResetToken', 'Company']);
const models = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
function stamp(model: string, data: any, id: string, creating: boolean): any {
  if (Array.isArray(data)) return data.map((d) => stamp(model, d, id, creating));
  const out = { ...data };
  delete out.companyId;
  if (creating && !SHARED.has(model)) out.companyId = id;
  for (const f of models.get(model)!.fields) {
    const v = out[f.name];
    if (f.kind !== 'object' || !v) continue;
    out[f.name] = { ...v };
    if (v.create) out[f.name].create = stamp(f.type, v.create, id, true);
    if (v.createMany) out[f.name].createMany = { ...v.createMany, data: stamp(f.type, v.createMany.data, id, true) };
  }
  return out;
}

export function scopeArgs(model: string, operation: string, args: any, id: string): any {
  const a = { ...(args ?? {}) };
  if (operation.startsWith('create')) {
    a.data = stamp(model, a.data, id, true);
    return a;
  }
  const where = a.where ?? {};
  a.where = { ...where, AND: [...[where.AND ?? []].flat(), { companyId: id }] };
  if (operation === 'upsert') {
    a.create = stamp(model, a.create, id, true);
    a.update = stamp(model, a.update, id, false);
  } else if (a.data) a.data = stamp(model, a.data, id, false);
  return a;
}

export const tenantExtension = Prisma.defineExtension({
  name: 'tenant',
  query: {
    $allModels: {
      $allOperations({ model, operation, args, query }) {
        return query(SHARED.has(model) ? args : scopeArgs(model, operation, args, companyId()));
      },
    },
  },
});

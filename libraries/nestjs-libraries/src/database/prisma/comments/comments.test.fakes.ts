// Test helper (not a spec): an in-memory stand-in for the Prisma delegates that
// honours `where`, so the specs exercise the repository's own scoping.
type Row = Record<string, any>;

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') {
      return (cond as Row[]).some((w) => matches(row, w));
    }
    if (key === 'integrationId_externalId' || key === 'organizationId_month') {
      return matches(row, cond as Row);
    }
    const value = row[key] === undefined ? null : row[key];
    if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
      return value === cond;
    }
    const c = cond as Row;
    return (
      (!('in' in c) || c.in.includes(value)) &&
      (!('notIn' in c) || !c.notIn.includes(value)) &&
      (!('not' in c) || value !== c.not) &&
      (!('gte' in c) || value >= c.gte) &&
      (!('lte' in c) || value <= c.lte) &&
      (!('lt' in c) || value < c.lt)
    );
  });

const apply = (row: Row, data: Row) => {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && 'increment' in (value as Row)) {
      row[key] = (row[key] || 0) + (value as Row).increment;
    } else {
      row[key] = value;
    }
  }
};

export const fakeTable = (rows: Row[] = [], unique: string[][] = []) => {
  let n = 0;
  const duplicate = (data: Row) =>
    unique.some(
      (keys) =>
        keys.every((k) => data[k] !== null && data[k] !== undefined) &&
        rows.some((r) => keys.every((k) => r[k] === data[k]))
    );
  const insert = (data: Row) => {
    if (duplicate(data)) {
      throw Object.assign(new Error('unique'), { code: 'P2002' });
    }
    const row = { id: data.id || `row-${++n}`, createdAt: new Date(), ...data };
    rows.push(row);
    return row;
  };
  const delegate = {
    findMany: async ({ where, orderBy, take }: Row = {}) => {
      let out = rows.filter((r) => matches(r, where));
      if (orderBy) {
        const [key, dir] = Object.entries(orderBy)[0] as [string, string];
        out = [...out].sort((a, b) => (a[key] > b[key] ? 1 : -1) * (dir === 'desc' ? -1 : 1));
      }
      return out.slice(0, take || out.length).map((r) => ({ ...r }));
    },
    findFirst: async ({ where }: Row = {}) => {
      const row = rows.find((r) => matches(r, where));
      return row ? { ...row } : null;
    },
    findUnique: async ({ where }: Row) => {
      const row = rows.find((r) => matches(r, where));
      return row ? { ...row } : null;
    },
    create: async ({ data }: Row) => insert(data),
    upsert: async ({ where, create, update }: Row) => {
      const row = rows.find((r) => matches(r, where));
      if (row) {
        apply(row, update);
        return row;
      }
      return insert(create);
    },
    update: async ({ where, data }: Row) => {
      const row = rows.find((r) => matches(r, where));
      if (!row) {
        throw new Error('not found');
      }
      apply(row, data);
      return row;
    },
    updateMany: async ({ where, data }: Row) => {
      const found = rows.filter((r) => matches(r, where));
      found.forEach((r) => apply(r, data));
      return { count: found.length };
    },
    deleteMany: async ({ where }: Row) => {
      let count = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matches(rows[i], where)) {
          rows.splice(i, 1);
          count++;
        }
      }
      return { count };
    },
    count: async ({ where }: Row = {}) => rows.filter((r) => matches(r, where)).length,
  };
  return { rows, delegate };
};

export const repo = (name: string, table: ReturnType<typeof fakeTable>) =>
  ({ model: { [name]: table.delegate } }) as any;

// A mocked platform: answers by "METHOD path-fragment", records every call.
export const fakeFetch = (
  routes: [string, string, any, number?, Record<string, string>?][]
) => {
  const calls: { method: string; url: string; body: any; headers: any }[] = [];
  const fn = jest.fn(async (url: string, init: any = {}) => {
    const method = init.method || 'GET';
    calls.push({
      method,
      url: String(url),
      body: init.body ? JSON.parse(init.body) : undefined,
      headers: init.headers,
    });
    const route = routes.find(([m, part]) => m === method && String(url).includes(part));
    if (!route) {
      throw new Error(`unexpected call ${method} ${String(url).split('?')[0]}`);
    }
    const [, , body, status = 200, headers = {}] = route;
    return {
      ok: status < 300,
      status,
      headers: new Headers(headers),
      json: async () => (typeof body === 'function' ? body() : body),
    } as any;
  });
  return { fn, calls };
};

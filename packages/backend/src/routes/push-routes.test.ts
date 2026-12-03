import { describe, it, expect } from 'vitest';
import { keepAccessibleIds, pushRoutes, toPublicJournalEntry } from './push.routes.js';

describe('keepAccessibleIds', () => {
  it('keeps accessible integers, drops non-integers, unknown ids and duplicates', () => {
    expect(keepAccessibleIds([1, 2, '3', 2, 9], new Set([1, 2, 3]))).toEqual([1, 2]);
  });
  it('returns an empty list for a non-array', () => {
    expect(keepAccessibleIds('1', new Set([1]))).toEqual([]);
    expect(keepAccessibleIds(undefined, new Set([1]))).toEqual([]);
  });
});

describe('GET /journal', () => {
  it('drops the IP, the country and the source', () => {
    const row = { id: 1, login: 'bob', serverConfigId: 2, createdAt: new Date(0), ip: '1.2.3.4', country: 'FR', source: 'teamspeak' };
    expect(Object.keys(toPublicJournalEntry(row)).sort()).toEqual(['createdAt', 'id', 'login', 'serverConfigId']);
  });

  function call(role: 'admin' | 'viewer') {
    const seen: { servers?: unknown; logs?: any } = {};
    const prisma = {
      tsServerConfig: { findMany: async (a: unknown) => { seen.servers = a; return [{ id: 2 }]; } },
      connectionLog: { findMany: async (a: unknown) => { seen.logs = a; return [{ id: 1, login: 'bob', serverConfigId: 2, createdAt: new Date(0) }]; } },
    };
    return new Promise<typeof seen & { body?: any }>((resolve) => {
      const req = { method: 'GET', url: '/journal', originalUrl: '/journal', headers: {}, query: {}, params: {}, user: { id: 7, username: 'u', role }, app: { locals: { prisma } } };
      const res = { statusCode: 200, status(c: number) { this.statusCode = c; return this; }, json(body: unknown) { resolve({ ...seen, body }); return this; } };
      (pushRoutes as unknown as (rq: unknown, rs: unknown, nx: (e?: unknown) => void) => void)(req, res, () => resolve(seen));
    });
  }

  it('lets a viewer through, limited to the servers they can access and to humans', async () => {
    const r = await call('viewer');
    expect(r.body.entries).toHaveLength(1);
    expect((r.servers as any).where.userAccess).toEqual({ some: { userId: 7 } });
    expect(r.logs.where).toEqual({ source: 'teamspeak', isBot: false, serverConfigId: { in: [2] } });
  });

  it('does not restrict the servers for an admin', async () => {
    const r = await call('admin');
    expect((r.servers as any).where.userAccess).toBeUndefined();
  });
});

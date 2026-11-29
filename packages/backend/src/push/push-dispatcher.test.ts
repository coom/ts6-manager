import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/index.js';
import type { FcmSender, SendResult } from './fcm.js';
import { PushDispatcher } from './push-dispatcher.js';

function setup(results: Record<string, SendResult | 'throw'>, serverExists = true) {
  const deleted: number[] = [];
  const sent: any[] = [];
  const dev = (id: number, muted: string | null) => ({
    id,
    fcmToken: `token${id}`,
    mutedServerIds: muted,
    user: { enabled: true, role: 'admin', serverAccess: [] },
  });
  const prisma = {
    tsServerConfig: { findUnique: async () => (serverExists ? { name: 'Srv' } : null) },
    pushDevice: {
      findMany: async () => [dev(1, null), dev(2, '[3]'), dev(3, null)],
      delete: async ({ where }: any) => void deleted.push(where.id),
    },
  } as unknown as PrismaClient;
  const sender = {
    isReady: async () => true,
    send: async (body: any) => {
      sent.push(body.message);
      const r = results[body.message.token] ?? 'ok';
      if (r === 'throw') throw new Error('boom');
      return r;
    },
  } as unknown as FcmSender;
  return { d: new PushDispatcher(prisma, sender), sent, deleted };
}

const change = (silent = false) => ({
  configId: 3,
  count: 2,
  diff: { joined: ['A'], left: [] },
  silent,
  at: new Date('2026-11-29T10:00:00.000Z'),
});

describe('PushDispatcher', () => {
  it('splits notify per muted device, survives failures and deletes invalid tokens', async () => {
    const { d, sent, deleted } = setup({ token1: 'throw', token2: 'invalid-token' });
    await d.dispatch(change());
    expect(sent.map((m) => m.data.notify)).toEqual(['1', '0', '1']);
    expect(deleted).toEqual([2]);
  });
  it('sends silent changes with notify 0', async () => {
    const { d, sent } = setup({});
    await d.dispatch(change(true));
    expect(sent.map((m) => m.data.notify)).toEqual(['0', '0', '0']);
  });
  it('uses the read time of the change as ts', async () => {
    const { d, sent } = setup({});
    await d.dispatch(change());
    expect(sent.map((m) => m.data.ts)).toEqual(Array(3).fill('2026-11-29T10:00:00.000Z'));
  });
  it('does nothing when the server config is gone', async () => {
    const { d, sent } = setup({}, false);
    await d.dispatch(change());
    expect(sent).toEqual([]);
  });
});

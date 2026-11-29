import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { resolveRecipients } from './recipients.js';

function row(
  id: number,
  user: { enabled: boolean; role: string; grants: number[] },
  muted: string | null = null,
) {
  return {
    id,
    fcmToken: `tok${id}`,
    mutedServerIds: muted,
    user: {
      enabled: user.enabled,
      role: user.role,
      serverAccess: user.grants.map((serverConfigId) => ({ serverConfigId })),
    },
  };
}

function stub(rows: unknown[]): PrismaClient {
  return { pushDevice: { findMany: async () => rows } } as unknown as PrismaClient;
}

describe('resolveRecipients', () => {
  it('excludes disabled users', async () => {
    const r = await resolveRecipients(
      stub([row(1, { enabled: false, role: 'admin', grants: [] })]),
      3,
    );
    expect(r).toEqual([]);
  });
  it('includes admins without grant', async () => {
    const r = await resolveRecipients(
      stub([row(1, { enabled: true, role: 'admin', grants: [] })]),
      3,
    );
    expect(r).toEqual([{ deviceId: 1, token: 'tok1', muted: false }]);
  });
  it('excludes viewers without grant, includes with grant', async () => {
    const r = await resolveRecipients(
      stub([
        row(1, { enabled: true, role: 'viewer', grants: [] }),
        row(2, { enabled: true, role: 'viewer', grants: [3] }),
      ]),
      3,
    );
    expect(r.map((x) => x.deviceId)).toEqual([2]);
  });
  it('marks muted servers', async () => {
    const r = await resolveRecipients(
      stub([
        row(1, { enabled: true, role: 'admin', grants: [] }, '[3]'),
        row(2, { enabled: true, role: 'admin', grants: [] }, '[4]'),
      ]),
      3,
    );
    expect(r.map((x) => x.muted)).toEqual([true, false]);
  });
});

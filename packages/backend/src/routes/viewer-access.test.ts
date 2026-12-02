import { describe, it, expect } from 'vitest';
import type { Router } from 'express';
import { complaintRoutes } from './complaints.routes.js';
import { messageRoutes } from './messages.routes.js';
import { clientRoutes, withoutIpFields } from './clients.routes.js';

// Runs a GET through the router as the given role and reports what came back:
// the status a guard answered with, or 'passed' when the request reached the
// TeamSpeak call (the fake pool below records it).
function getAs(router: Router, url: string, role: 'admin' | 'viewer') {
  return new Promise<{ status: number | 'passed'; body?: unknown }>((resolve) => {
    const req = {
      method: 'GET', url, originalUrl: url, headers: {}, query: {}, params: { configId: '1', sid: '1' },
      user: { id: 1, username: 'u', role },
      app: { locals: { connectionPool: { getClient: () => ({ execute: async () => { resolve({ status: 'passed' }); return []; } }) } } },
    };
    const res = {
      statusCode: 200,
      status(code: number) { this.statusCode = code; return this; },
      json(body: unknown) { resolve({ status: this.statusCode, body }); return this; },
    };
    (router as unknown as (rq: unknown, rs: unknown, nx: () => void) => void)(req, res, () => resolve({ status: 404 }));
  });
}

describe('viewer access to sensitive reads', () => {
  it.each([
    ['complaints list', complaintRoutes, '/'],
    ['offline messages list', messageRoutes, '/'],
    ['offline message content', messageRoutes, '/7'],
  ])('refuses the %s to a viewer and lets an admin through', async (_name, router, url) => {
    expect((await getAs(router, url, 'viewer')).status).toBe(403);
    expect((await getAs(router, url, 'admin')).status).toBe('passed');
  });

  it('still serves clientinfo to a viewer', async () => {
    expect((await getAs(clientRoutes, '/5', 'viewer')).status).toBe('passed');
  });
});

describe('withoutIpFields', () => {
  it('drops address fields from clientinfo rows and keeps the rest', () => {
    const row = {
      client_nickname: 'Bob', connection_client_ip: '1.2.3.4', client_lastip: '1.2.3.4',
      connection_client_ipv6: '::1', client_description: 'x', client_flag_avatar: 'a',
    };
    expect(withoutIpFields([row])).toEqual([{ client_nickname: 'Bob', client_description: 'x', client_flag_avatar: 'a' }]);
    expect(withoutIpFields(row)).toEqual({ client_nickname: 'Bob', client_description: 'x', client_flag_avatar: 'a' });
  });

  it('returns non-object values untouched', () => {
    expect(withoutIpFields(null)).toBeNull();
    expect(withoutIpFields('x')).toBe('x');
  });
});

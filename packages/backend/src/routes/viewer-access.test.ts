import { describe, it, expect } from 'vitest';
import type { Router } from 'express';
import { complaintRoutes } from './complaints.routes.js';
import { messageRoutes } from './messages.routes.js';
import { clientRoutes, withoutIpFields } from './clients.routes.js';
import { serverGroupRoutes } from './server-groups.routes.js';
import { channelGroupRoutes } from './channel-groups.routes.js';
import { permissionRoutes } from './permissions.routes.js';
import { fileRoutes } from './files.routes.js';
import { instanceRoutes } from './instance.routes.js';
import { virtualServerRoutes } from './virtual-servers.routes.js';
import { channelRoutes } from './channels.routes.js';
import { musicRequestRoutes } from './music-requests.routes.js';
import { musicBotRoutes } from './music-bots.routes.js';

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

  it.each([
    ['server groups', serverGroupRoutes, '/'],
    ['server group members', serverGroupRoutes, '/6/members'],
    ['server group permissions', serverGroupRoutes, '/6/permissions'],
    ['channel groups', channelGroupRoutes, '/'],
    ['channel group clients', channelGroupRoutes, '/5/clients'],
    ['channel group permissions', channelGroupRoutes, '/5/permissions'],
    ['permission list', permissionRoutes, '/'],
    ['permission search', permissionRoutes, '/find'],
    ['permission overview', permissionRoutes, '/overview/9'],
    ['channel permissions', channelRoutes, '/2/permissions'],
    ['client permissions', clientRoutes, '/9/permissions'],
    ['client groups', clientRoutes, '/5/groups'],
    ['file list', fileRoutes, '/2'],
    ['instance info', instanceRoutes, '/'],
    ['host info', instanceRoutes, '/host'],
    ['version', instanceRoutes, '/version'],
    ['virtual server info', virtualServerRoutes, '/1/info'],
    ['virtual server connection info', virtualServerRoutes, '/1/connection-info'],
    ['music requests', musicRequestRoutes, '/'],
  ])('refuses the %s to a viewer only', async (_name, router, url) => {
    expect((await getAs(router, url, 'viewer')).status).toBe(403);
    expect((await getAs(router, url, 'admin')).status).not.toBe(403);
  });

  it('still lists virtual servers for a viewer (server picker)', async () => {
    expect((await getAs(virtualServerRoutes, '/', 'viewer')).status).not.toBe(403);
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

describe('music bot details', () => {
  it('never returns the server or channel password', async () => {
    const body = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const req = {
        method: 'GET', url: '/3', originalUrl: '/3', headers: {}, query: {}, params: {},
        user: { id: 1, username: 'u', role: 'admin' },
        app: { locals: {
          prisma: { musicBot: { findUnique: async () => ({
            id: 3, name: 'DJ', serverPassword: 'secret-s', channelPassword: 'secret-c', identityData: 'id',
          }) } },
          voiceBotManager: { getBot: () => undefined },
        } },
      };
      const res = {
        statusCode: 200,
        status(code: number) { this.statusCode = code; return this; },
        json(b: Record<string, unknown>) { resolve(b); return this; },
      };
      (musicBotRoutes as unknown as (rq: unknown, rs: unknown, nx: (e?: unknown) => void) => void)(req, res, reject);
    });
    expect(body.name).toBe('DJ');
    expect(body.serverPassword).toBeUndefined();
    expect(body.channelPassword).toBeUndefined();
    expect(body.identityData).toBeUndefined();
  });
});

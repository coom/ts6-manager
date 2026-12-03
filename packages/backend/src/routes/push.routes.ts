import { Router, Request, Response } from 'express';
import { requireRole } from '../middleware/rbac.js';
import { AppError } from '../middleware/error-handler.js';
import { encrypt } from '../utils/crypto.js';
import { parseServiceAccount } from '../push/service-account.js';
import { parseMutedIds } from '../push/presence-message.js';
import type { PresenceTracker } from '../push/presence-tracker.js';
import type { PushDispatcher } from '../push/push-dispatcher.js';
import type { FcmSender } from '../push/fcm.js';

export const pushRoutes: Router = Router();

const MAX_TOKEN_LENGTH = 4096;
const MAX_LABEL_LENGTH = 64;
const MAX_PLATFORM_LENGTH = 32;

/** Keep only integer ids present in `accessible`, without duplicates. */
export function keepAccessibleIds(ids: unknown, accessible: Set<number>): number[] {
  if (!Array.isArray(ids)) return [];
  const out = new Set<number>();
  for (const id of ids) {
    if (Number.isInteger(id) && accessible.has(id)) out.add(id);
  }
  return [...out];
}

/** Same visibility rule as GET /api/servers. */
function accessibleWhere(req: Request, extra: Record<string, unknown> = {}) {
  return {
    ...(req.user?.role === 'admin' ? {} : { userAccess: { some: { userId: req.user!.id } } }),
    ...extra,
  };
}

/** The journal as a viewer may see it: who arrived, where and when. Never the IP, the country or the source. */
export function toPublicJournalEntry(row: { id: number; login: string; serverConfigId: number | null; createdAt: Date }) {
  return { id: row.id, login: row.login, serverConfigId: row.serverConfigId, createdAt: row.createdAt };
}

function parseId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new AppError(400, 'Invalid id');
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError(400, 'Invalid id');
  return id;
}

async function findOwnDevice(req: Request, id: number) {
  const device = await req.app.locals.prisma.pushDevice.findUnique({ where: { id } });
  if (!device || device.userId !== req.user!.id) throw new AppError(404, 'Device not found');
  return device;
}

async function loadSettings(req: Request) {
  return req.app.locals.prisma.pushSettings.findFirst({ orderBy: { id: 'asc' } });
}

function settingsView(row: any) {
  return {
    enabled: !!row?.enabled,
    configured: !!row?.serviceAccountJson,
    projectId: row?.projectId ?? null,
  };
}

// POST /api/push/devices
pushRoutes.post('/devices', async (req: Request, res: Response, next) => {
  try {
    const { fcmToken, label, platform } = req.body ?? {};
    if (typeof fcmToken !== 'string' || !fcmToken || fcmToken.length > MAX_TOKEN_LENGTH) {
      throw new AppError(400, 'fcmToken is required');
    }
    if (label != null && (typeof label !== 'string' || label.length > MAX_LABEL_LENGTH)) {
      throw new AppError(400, 'label must be a string of at most 64 characters');
    }
    if (platform != null && (typeof platform !== 'string' || !platform || platform.length > MAX_PLATFORM_LENGTH)) {
      throw new AppError(400, 'Invalid platform');
    }

    const prisma = req.app.locals.prisma;
    const userId = req.user!.id;
    const existing = await prisma.pushDevice.findUnique({ where: { fcmToken } });
    const common = {
      ...(label != null ? { label } : {}),
      ...(platform != null ? { platform } : {}),
      lastSeenAt: new Date(),
    };

    let device;
    if (existing) {
      // A token moving to another user must not inherit the previous owner's preferences.
      device = await prisma.pushDevice.update({
        where: { id: existing.id },
        data: existing.userId === userId ? common : { ...common, userId, mutedServerIds: null },
      });
    } else {
      device = await prisma.pushDevice.create({ data: { fcmToken, userId, ...common } });
    }
    res.json({ id: device.id });
  } catch (err) { next(err); }
});

// GET /api/push/devices
pushRoutes.get('/devices', async (req: Request, res: Response, next) => {
  try {
    const devices = await req.app.locals.prisma.pushDevice.findMany({
      where: { userId: req.user!.id },
      orderBy: { id: 'asc' },
    });
    res.json(devices.map((d: any) => ({
      id: d.id,
      label: d.label,
      platform: d.platform,
      mutedServerIds: parseMutedIds(d.mutedServerIds),
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
    })));
  } catch (err) { next(err); }
});

// PATCH /api/push/devices/:id
pushRoutes.patch('/devices/:id', async (req: Request, res: Response, next) => {
  try {
    const id = parseId(String(req.params.id));
    if (!Array.isArray(req.body?.mutedServerIds)) throw new AppError(400, 'mutedServerIds must be an array');
    await findOwnDevice(req, id);

    const prisma = req.app.locals.prisma;
    const servers = await prisma.tsServerConfig.findMany({ where: accessibleWhere(req), select: { id: true } });
    const kept = keepAccessibleIds(req.body.mutedServerIds, new Set(servers.map((s: any) => s.id)));
    await prisma.pushDevice.update({ where: { id }, data: { mutedServerIds: JSON.stringify(kept) } });
    res.json({ id, mutedServerIds: kept });
  } catch (err) { next(err); }
});

// DELETE /api/push/devices/:id
pushRoutes.delete('/devices/:id', async (req: Request, res: Response, next) => {
  try {
    const id = parseId(String(req.params.id));
    await findOwnDevice(req, id);
    await req.app.locals.prisma.pushDevice.delete({ where: { id } });
    res.json({ success: true });
  } catch (err) { next(err); }
});

// GET /api/push/presence (tracker memory only, never a live read)
pushRoutes.get('/presence', async (req: Request, res: Response, next) => {
  try {
    const tracker: PresenceTracker = req.app.locals.presenceTracker;
    const servers = await req.app.locals.prisma.tsServerConfig.findMany({
      where: accessibleWhere(req, { enabled: true }),
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    res.json(servers.map((s: any) => {
      const state = tracker.getState(s.id);
      return {
        serverConfigId: s.id,
        serverName: s.name,
        count: state.count,
        updatedAt: state.updatedAt,
        watched: tracker.isWatched(s.id),
      };
    }));
  } catch (err) { next(err); }
});

// GET /api/push/journal: the latest human TeamSpeak arrivals on the servers the user can see, without IP or country
pushRoutes.get('/journal', async (req: Request, res: Response, next) => {
  try {
    const prisma = req.app.locals.prisma;
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit)) || 20));
    const servers = await prisma.tsServerConfig.findMany({ where: accessibleWhere(req), select: { id: true } });
    const rows = await prisma.connectionLog.findMany({
      where: { source: 'teamspeak', isBot: false, serverConfigId: { in: servers.map((x: { id: number }) => x.id) } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, login: true, serverConfigId: true, createdAt: true },
    });
    res.json({ entries: rows.map(toPublicJournalEntry) });
  } catch (err) { next(err); }
});

// POST /api/push/test
pushRoutes.post('/test', async (req: Request, res: Response, next) => {
  try {
    const sender: FcmSender = req.app.locals.fcmSender;
    const dispatcher: PushDispatcher = req.app.locals.pushDispatcher;
    if (!(await sender.isReady())) throw new AppError(409, 'Push notifications are not configured');
    const sent = await dispatcher.sendTest(req.user!.id);
    res.json({ sent });
  } catch (err) { next(err); }
});

// GET /api/push/settings (admin)
pushRoutes.get('/settings', requireRole('admin'), async (req: Request, res: Response, next) => {
  try {
    res.json(settingsView(await loadSettings(req)));
  } catch (err) { next(err); }
});

// PUT /api/push/settings (admin)
pushRoutes.put('/settings', requireRole('admin'), async (req: Request, res: Response, next) => {
  try {
    const { enabled, serviceAccountJson } = req.body ?? {};
    if (enabled !== undefined && typeof enabled !== 'boolean') {
      throw new AppError(400, 'enabled must be a boolean');
    }
    if (serviceAccountJson !== undefined && typeof serviceAccountJson !== 'string') {
      throw new AppError(400, 'serviceAccountJson must be a string');
    }

    const data: Record<string, unknown> = {};
    if (enabled !== undefined) data.enabled = enabled;
    if (serviceAccountJson) {
      const account = parseServiceAccount(serviceAccountJson);
      data.serviceAccountJson = encrypt(serviceAccountJson);
      data.projectId = account.projectId;
    }

    const prisma = req.app.locals.prisma;
    const current = await loadSettings(req);
    const row = current
      ? await prisma.pushSettings.update({ where: { id: current.id }, data })
      : await prisma.pushSettings.create({ data });
    (req.app.locals.fcmSender as FcmSender).reset();
    res.json(settingsView(row));
  } catch (err) { next(err); }
});

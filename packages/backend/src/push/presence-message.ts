import type { PresenceDiff } from './presence-diff.js';

const MAX_NAMES = 10;
const MAX_NAME_LENGTH = 64;
const MAX_PAYLOAD_BYTES = 3800;

export interface PresenceDataInput {
  type: 'presence' | 'test';
  serverConfigId: number;
  serverName: string;
  count: number;
  diff: PresenceDiff;
  notify: boolean;
  ts: Date;
}

function capNames(names: string[]): { kept: string[]; more: number } {
  const kept = names.slice(0, MAX_NAMES).map((n) => n.slice(0, MAX_NAME_LENGTH));
  return { kept, more: Math.max(0, names.length - kept.length) };
}

function byteSize(data: Record<string, string>): number {
  return Object.entries(data).reduce(
    (sum, [k, v]) => sum + Buffer.byteLength(k) + Buffer.byteLength(v),
    0,
  );
}

export function buildPresenceData(p: PresenceDataInput): Record<string, string> {
  const joined = capNames(p.diff.joined);
  const left = capNames(p.diff.left);
  const build = (): Record<string, string> => ({
    type: p.type,
    v: '1',
    serverConfigId: String(p.serverConfigId),
    serverName: p.serverName.slice(0, MAX_NAME_LENGTH),
    count: String(p.count),
    joined: JSON.stringify(joined.kept),
    left: JSON.stringify(left.kept),
    joinedMore: String(joined.more),
    leftMore: String(left.more),
    notify: p.notify ? '1' : '0',
    ts: p.ts.toISOString(),
  });
  let data = build();
  while (byteSize(data) > MAX_PAYLOAD_BYTES && (joined.kept.length > 0 || left.kept.length > 0)) {
    const target = joined.kept.length >= left.kept.length ? joined : left;
    target.kept.pop();
    target.more++;
    data = build();
  }
  return data;
}

export function buildFcmMessage(
  token: string,
  data: Record<string, string>,
): { message: Record<string, unknown> } {
  return {
    message: {
      token,
      data,
      android: {
        priority: data.notify === '1' ? 'HIGH' : 'NORMAL',
        ttl: '3600s',
        collapse_key: `presence-${data.serverConfigId}`,
      },
    },
  };
}

export function parseMutedIds(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  } catch {
    return [];
  }
}

import type { PresenceDiff } from './presence-diff.js';

const MAX_NAMES = 10;
const MAX_NAME_LENGTH = 64;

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

export function buildPresenceData(p: PresenceDataInput): Record<string, string> {
  const joined = capNames(p.diff.joined);
  const left = capNames(p.diff.left);
  return {
    type: p.type,
    v: '1',
    serverConfigId: String(p.serverConfigId),
    serverName: p.serverName,
    count: String(p.count),
    joined: JSON.stringify(joined.kept),
    left: JSON.stringify(left.kept),
    joinedMore: String(joined.more),
    leftMore: String(left.more),
    notify: p.notify ? '1' : '0',
    ts: p.ts.toISOString(),
  };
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

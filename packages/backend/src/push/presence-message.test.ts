import { describe, expect, it } from 'vitest';
import { buildFcmMessage, buildPresenceData, parseMutedIds } from './presence-message.js';

const base = {
  type: 'presence' as const,
  serverConfigId: 3,
  serverName: 'Srv',
  count: 4,
  notify: true,
  ts: new Date('2026-11-29T18:02:11.000Z'),
};
const names = (n: number, len = 3) => Array.from({ length: n }, (_, i) => `${i}`.padEnd(len, 'x'));

describe('buildPresenceData', () => {
  it('keeps 10 names and counts the rest', () => {
    const d = buildPresenceData({ ...base, diff: { joined: names(13), left: [] } });
    expect(JSON.parse(d.joined)).toHaveLength(10);
    expect(d.joinedMore).toBe('3');
    expect(d.leftMore).toBe('0');
  });

  it('cuts names to 64 characters', () => {
    const d = buildPresenceData({ ...base, diff: { joined: ['a'.repeat(100)], left: [] } });
    expect(JSON.parse(d.joined)[0]).toHaveLength(64);
  });

  it('stringifies every value and sets v to "1"', () => {
    const d = buildPresenceData({ ...base, diff: { joined: ['A'], left: ['B'] } });
    expect(Object.values(d).every((v) => typeof v === 'string')).toBe(true);
    expect(d.v).toBe('1');
    expect(d.notify).toBe('1');
    expect(d.serverConfigId).toBe('3');
    expect(d.ts).toBe('2026-11-29T18:02:11.000Z');
  });

  it('holds a 4 KB payload limit for 10 names of 64 characters', () => {
    const d = buildPresenceData({
      ...base,
      diff: { joined: names(10, 64), left: names(10, 64) },
    });
    expect(JSON.stringify(d).length).toBeLessThan(4096);
  });
});

describe('buildFcmMessage', () => {
  it('uses HIGH only when notify is "1"', () => {
    const hi = buildFcmMessage('tok', { notify: '1', serverConfigId: '3' }).message as any;
    const lo = buildFcmMessage('tok', { notify: '0', serverConfigId: '3' }).message as any;
    expect(hi.android).toEqual({ priority: 'HIGH', ttl: '3600s', collapse_key: 'presence-3' });
    expect(lo.android.priority).toBe('NORMAL');
    expect(hi.token).toBe('tok');
  });
});

describe('parseMutedIds', () => {
  it('returns [] on garbage', () => {
    expect(parseMutedIds('{nope')).toEqual([]);
    expect(parseMutedIds('"x"')).toEqual([]);
    expect(parseMutedIds(null)).toEqual([]);
  });
  it('parses ids', () => {
    expect(parseMutedIds('[1,2]')).toEqual([1, 2]);
  });
});

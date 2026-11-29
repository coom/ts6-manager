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

  const bytes = (d: Record<string, string>) =>
    Object.entries(d).reduce((n, [k, v]) => n + Buffer.byteLength(k) + Buffer.byteLength(v), 0);
  const cases: Array<[string, string, string]> = [
    ['64 CJK characters', '\u4e2d'.repeat(64), 'Srv'],
    ['64 control characters', '\u0001'.repeat(64), 'Srv'],
    ['64 ASCII characters with a 200-character serverName', 'a'.repeat(64), 'S'.repeat(200)],
  ];
  for (const [label, name, serverName] of cases) {
    it(`stays within the byte budget for 10+10 names of ${label}`, () => {
      const d = buildPresenceData({
        ...base,
        serverName,
        diff: { joined: Array(10).fill(name), left: Array(10).fill(name) },
      });
      expect(bytes(d)).toBeLessThanOrEqual(3800);
      expect(JSON.parse(d.joined).length + Number(d.joinedMore)).toBe(10);
      expect(JSON.parse(d.left).length + Number(d.leftMore)).toBe(10);
      expect(d.serverName.length).toBeLessThanOrEqual(64);
    });
  }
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

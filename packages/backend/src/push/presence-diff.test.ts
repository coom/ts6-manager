import { describe, it, expect } from 'vitest';
import { countChannelClients } from '../discord/member-count.js';
import type { MusicBotIdentity } from '../discord/member-count.js';
import { snapshotFromClientList, diffSnapshots, mergeDiffs, isEmptyDiff } from './presence-diff.js';

const noBots = (): MusicBotIdentity => ({ clids: new Set(), nicknames: new Set() });

describe('snapshotFromClientList', () => {
  it('excludes query clients and music bots by clid', () => {
    const bots = { clids: new Set(['9']), nicknames: new Set<string>() };
    const snap = snapshotFromClientList(
      [
        { clid: '1', client_type: '0', client_nickname: 'A' },
        { clid: '2', client_type: '1', client_nickname: 'Query' },
        { clid: '9', client_type: '0', client_nickname: 'Bot' },
      ],
      bots,
    );
    expect([...snap.entries()]).toEqual([['1', 'A']]);
  });

  it('excludes music bots by nickname', () => {
    const bots = { clids: new Set<string>(), nicknames: new Set(['DJ']) };
    const snap = snapshotFromClientList(
      [
        { clid: '5', client_type: '0', client_nickname: 'DJ' },
        { clid: '6', client_type: '0', client_nickname: 'B' },
      ],
      bots,
    );
    expect(snap.has('5')).toBe(false);
    expect(snap.get('6')).toBe('B');
  });

  it('falls back to Client #<clid> and tolerates non-array input', () => {
    expect(snapshotFromClientList([{ clid: '4', client_type: 0 }], noBots()).get('4')).toBe('Client #4');
    expect(snapshotFromClientList(null, noBots()).size).toBe(0);
  });

  it('size equals countChannelClients(list, null, bots) on a mixed list', () => {
    const bots = { clids: new Set(['3']), nicknames: new Set(['DJ']) };
    const list = [
      { clid: '1', cid: '1', client_type: '0', client_nickname: 'A' },
      { clid: '2', cid: '2', client_type: '1', client_nickname: 'Q' },
      { clid: '3', cid: '1', client_type: '0', client_nickname: 'Bot' },
      { clid: '4', cid: '2', client_type: '0', client_nickname: 'DJ' },
      { clid: '5', cid: '2', client_type: '0', client_nickname: 'E' },
    ];
    expect(snapshotFromClientList(list, bots).size).toBe(countChannelClients(list, null, bots));
  });
});

describe('diffSnapshots', () => {
  it('reports arrivals and departures', () => {
    const prev = new Map([['1', 'A'], ['2', 'B']]);
    const next = new Map([['2', 'B'], ['3', 'C']]);
    expect(diffSnapshots(prev, next)).toEqual({ joined: ['C'], left: ['A'] });
  });

  it('ignores a nickname change on the same clid', () => {
    const d = diffSnapshots(new Map([['1', 'A']]), new Map([['1', 'A2']]));
    expect(isEmptyDiff(d)).toBe(true);
  });

  it('cancels a reconnect', () => {
    const d = diffSnapshots(new Map([['1', 'A']]), new Map([['7', 'A']]));
    expect(d).toEqual({ joined: [], left: [] });
  });

  it('handles duplicate nicknames', () => {
    const d = diffSnapshots(new Map([['1', 'A'], ['2', 'A']]), new Map([['2', 'A']]));
    expect(d).toEqual({ joined: [], left: ['A'] });
  });
});

describe('mergeDiffs', () => {
  it('cancels a left then a join of the same name', () => {
    const d = mergeDiffs({ joined: [], left: ['A'] }, { joined: ['A'], left: [] });
    expect(isEmptyDiff(d)).toBe(true);
  });

  it('keeps a before b order', () => {
    const d = mergeDiffs({ joined: ['A'], left: ['X'] }, { joined: ['B'], left: ['Y'] });
    expect(d).toEqual({ joined: ['A', 'B'], left: ['X', 'Y'] });
  });
});

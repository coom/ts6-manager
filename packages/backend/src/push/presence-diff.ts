import { isMusicBotClient, type MusicBotIdentity } from '../discord/member-count.js';

/** clid -> nickname of the real clients on one server (query clients and music bots excluded). */
export type Snapshot = Map<string, string>;

export interface PresenceDiff {
  joined: string[];
  left: string[];
}

/** Snapshot of the real clients in a clientlist result. Same filter as
 *  countChannelClients(list, null, bots). */
export function snapshotFromClientList(list: unknown, bots: MusicBotIdentity): Snapshot {
  const snap: Snapshot = new Map();
  for (const c of Array.isArray(list) ? list : []) {
    const clid = String(c.clid);
    if (String(c.client_type) !== '0') continue;
    if (isMusicBotClient(clid, c.client_nickname || '', bots)) continue;
    snap.set(clid, c.client_nickname || `Client #${clid}`);
  }
  return snap;
}

/** Cancel names present in both lists, one occurrence for one occurrence.
 *  Absorbs a reconnect (leave + join of the same name). Order is preserved. */
function cancelPairs(joined: string[], left: string[]): PresenceDiff {
  const pendingLeft = new Map<string, number>();
  for (const n of left) pendingLeft.set(n, (pendingLeft.get(n) ?? 0) + 1);
  const outJoined: string[] = [];
  const cancelledJoin = new Map<string, number>();
  for (const n of joined) {
    const k = pendingLeft.get(n) ?? 0;
    if (k > 0) {
      pendingLeft.set(n, k - 1);
      cancelledJoin.set(n, (cancelledJoin.get(n) ?? 0) + 1);
    } else {
      outJoined.push(n);
    }
  }
  const outLeft: string[] = [];
  for (const n of left) {
    const k = cancelledJoin.get(n) ?? 0;
    if (k > 0) cancelledJoin.set(n, k - 1);
    else outLeft.push(n);
  }
  return { joined: outJoined, left: outLeft };
}

/** Arrivals and departures between two snapshots. A clid present in both is
 *  not a change, even if its nickname changed. */
export function diffSnapshots(prev: Snapshot, next: Snapshot): PresenceDiff {
  const joined: string[] = [];
  const left: string[] = [];
  for (const [clid, name] of next) if (!prev.has(clid)) joined.push(name);
  for (const [clid, name] of prev) if (!next.has(clid)) left.push(name);
  return cancelPairs(joined, left);
}

/** Combine two successive diffs (a before b), cancelling matching names. */
export function mergeDiffs(a: PresenceDiff, b: PresenceDiff): PresenceDiff {
  return cancelPairs([...a.joined, ...b.joined], [...a.left, ...b.left]);
}

export function isEmptyDiff(d: PresenceDiff): boolean {
  return d.joined.length === 0 && d.left.length === 0;
}

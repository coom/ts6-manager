import type { EventEmitter } from 'events';
import type { MusicBotIdentity } from '../discord/member-count.js';
import {
  snapshotFromClientList,
  diffSnapshots,
  mergeDiffs,
  isEmptyDiff,
  type Snapshot,
  type PresenceDiff,
} from './presence-diff.js';

export interface PresenceChange {
  configId: number;
  count: number;
  diff: PresenceDiff; // empty when silent
  silent: boolean; // true for baselines and rebaselines
  /** When the emitted state was read (latest snapshot for a cooldown flush). */
  at: Date;
}

export interface PresenceTrackerDeps {
  /** WebQuery 'clientlist' on sid 1. */
  readClientList(configId: number): Promise<unknown>;
  botIdentity(configId: number): MusicBotIdentity;
  onChange(change: PresenceChange): void;
  now?: () => number;
}

export const PRESENCE_TIMING = {
  debounceMs: 2000,
  maxDelayMs: 5000,
  resyncMs: 60000,
  cooldownMs: 10000,
  staleMs: 120000,
  maxFailures: 3,
};

/** The journal subscribes to the first virtual server only. */
const WATCHED_SID = 1;

interface ServerState {
  snapshot: Snapshot | null;
  count: number | null;
  lastEmittedCount: number | null;
  lastGoodReadAt: number | null;
  failures: number;
  /** sshDisconnected seen since the last good read. */
  disconnected: boolean;
  readTimer: ReturnType<typeof setTimeout> | null;
  /** Time of the first event of the current debounce window. */
  windowStart: number | null;
  /** Time of the last non-silent emit (cooldown reference). */
  lastNotifyAt: number | null;
  pendingDiff: PresenceDiff | null;
  cooldownTimer: ReturnType<typeof setTimeout> | null;
  /** A read was requested while another one was in flight. */
  rereadQueued: boolean;
}

function newState(): ServerState {
  return {
    snapshot: null,
    count: null,
    lastEmittedCount: null,
    lastGoodReadAt: null,
    failures: 0,
    disconnected: false,
    readTimer: null,
    windowStart: null,
    lastNotifyAt: null,
    pendingDiff: null,
    cooldownTimer: null,
    rereadQueued: false,
  };
}

const EMPTY_DIFF: PresenceDiff = { joined: [], left: [] };

/** Live presence of the watched servers: SSH enter/left events schedule a
 *  debounced clientlist read, which is diffed against the previous snapshot.
 *  First reads and reads after an interruption are silent baselines, and
 *  non-silent changes are rate limited per server by a cooldown. */
export class PresenceTracker {
  private readonly states = new Map<number, ServerState>();
  /** In-flight read per server, kept apart from the state so a re-watch
   *  never starts a second concurrent read. */
  private readonly inflight = new Set<number>();
  private resyncTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private readonly now: () => number;

  constructor(private readonly deps: PresenceTrackerDeps) {
    this.now = deps.now ?? Date.now;
  }

  start(): void {
    this.stopped = false;
    if (this.resyncTimer) return;
    this.resyncTimer = setInterval(() => {
      for (const id of this.states.keys()) this.requestRead(id);
    }, PRESENCE_TIMING.resyncMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.resyncTimer) clearInterval(this.resyncTimer);
    this.resyncTimer = null;
    for (const st of this.states.values()) this.clearTimers(st);
  }

  attach(bridge: EventEmitter): void {
    bridge.on('tsEvent', (configId: number, sid: number, eventName: string) => {
      if (eventName !== 'notifycliententerview' && eventName !== 'notifyclientleftview') return;
      const st = this.watchedState(configId, sid);
      if (st) this.scheduleDebouncedRead(configId, st);
    });
    bridge.on('sshDisconnected', (configId: number, sid: number) => {
      const st = this.watchedState(configId, sid);
      if (st) st.disconnected = true;
    });
    bridge.on('sshConnected', (configId: number, sid: number) => {
      const st = this.watchedState(configId, sid);
      if (!st) return;
      // The immediate read covers any event still waiting in the window.
      this.clearReadTimer(st);
      this.requestRead(configId);
    });
  }

  /** Start watching a server (or restart from scratch if already watched)
   *  with an immediate baseline read. */
  watch(configId: number): void {
    const old = this.states.get(configId);
    if (old) this.clearTimers(old);
    this.states.set(configId, newState());
    this.requestRead(configId);
  }

  unwatch(configId: number): void {
    const st = this.states.get(configId);
    if (!st) return;
    this.clearTimers(st);
    this.states.delete(configId);
  }

  isWatched(configId: number): boolean {
    return this.states.has(configId);
  }

  getState(configId: number): { count: number | null; updatedAt: Date | null } {
    const st = this.states.get(configId);
    return {
      count: st?.count ?? null,
      updatedAt: st?.lastGoodReadAt != null ? new Date(st.lastGoodReadAt) : null,
    };
  }

  private watchedState(configId: number, sid: number): ServerState | undefined {
    if (sid !== WATCHED_SID) return undefined;
    return this.states.get(configId);
  }

  private scheduleDebouncedRead(configId: number, st: ServerState): void {
    if (this.stopped) return;
    const now = this.now();
    if (st.readTimer) clearTimeout(st.readTimer);
    else st.windowStart = now;
    const delay = Math.min(PRESENCE_TIMING.debounceMs, (st.windowStart ?? now) + PRESENCE_TIMING.maxDelayMs - now);
    st.readTimer = setTimeout(
      () => {
        st.readTimer = null;
        st.windowStart = null;
        this.requestRead(configId);
      },
      Math.max(0, delay),
    );
  }

  /** Read now, or right after the read already in flight for this server. */
  private requestRead(configId: number): void {
    const st = this.states.get(configId);
    if (!st || this.stopped) return;
    if (this.inflight.has(configId)) {
      st.rereadQueued = true;
      return;
    }
    this.inflight.add(configId);
    void this.read(configId, st).finally(() => {
      this.inflight.delete(configId);
      const current = this.states.get(configId);
      if (current?.rereadQueued) {
        current.rereadQueued = false;
        this.requestRead(configId);
      }
    });
  }

  private async read(configId: number, st: ServerState): Promise<void> {
    let next: Snapshot;
    try {
      const list = await this.deps.readClientList(configId);
      next = snapshotFromClientList(list, this.deps.botIdentity(configId));
    } catch (err: any) {
      if (this.states.get(configId) !== st) return;
      st.failures++;
      console.warn(`[Presence] clientlist failed for server ${configId} (${st.failures} in a row): ${err?.message ?? err}`);
      return;
    }
    // Unwatched, re-watched or stopped while the read was in flight.
    if (this.states.get(configId) !== st || this.stopped) return;

    const now = this.now();
    const prev = st.snapshot;
    const baseline =
      prev === null ||
      st.disconnected ||
      st.failures >= PRESENCE_TIMING.maxFailures ||
      (st.lastGoodReadAt !== null && now - st.lastGoodReadAt > PRESENCE_TIMING.staleMs);

    st.snapshot = next;
    st.count = next.size;
    st.lastGoodReadAt = now;
    st.failures = 0;
    st.disconnected = false;

    if (baseline || prev === null) {
      st.pendingDiff = null;
      this.clearCooldownTimer(st);
      if (st.count !== st.lastEmittedCount) this.emit(configId, st, EMPTY_DIFF, true);
      return;
    }

    const diff = diffSnapshots(prev, next);
    if (st.pendingDiff === null && isEmptyDiff(diff) && st.count === st.lastEmittedCount) return;

    const cooldownEnd = st.lastNotifyAt === null ? now : st.lastNotifyAt + PRESENCE_TIMING.cooldownMs;
    if (st.pendingDiff !== null || cooldownEnd > now) {
      st.pendingDiff = mergeDiffs(st.pendingDiff ?? EMPTY_DIFF, diff);
      if (!st.cooldownTimer) {
        st.cooldownTimer = setTimeout(() => this.flushPending(configId, st), Math.max(0, cooldownEnd - now));
      }
      return;
    }
    this.emit(configId, st, diff, false);
  }

  /** Cooldown expired: send the changes merged during it, if any remain. */
  private flushPending(configId: number, st: ServerState): void {
    st.cooldownTimer = null;
    const diff = st.pendingDiff;
    st.pendingDiff = null;
    if (diff === null || this.states.get(configId) !== st) return;
    if (isEmptyDiff(diff) && st.count === st.lastEmittedCount) return;
    this.emit(configId, st, diff, false);
  }

  private emit(configId: number, st: ServerState, diff: PresenceDiff, silent: boolean): void {
    const count = st.count ?? 0;
    st.lastEmittedCount = count;
    if (!silent) st.lastNotifyAt = this.now();
    // Only emitted after a good read, so lastGoodReadAt is the snapshot time.
    const at = new Date(st.lastGoodReadAt ?? this.now());
    try {
      this.deps.onChange({ configId, count, diff, silent, at });
    } catch (err: any) {
      console.error(`[Presence] onChange failed for server ${configId}: ${err?.message ?? err}`);
    }
  }

  private clearReadTimer(st: ServerState): void {
    if (st.readTimer) clearTimeout(st.readTimer);
    st.readTimer = null;
    st.windowStart = null;
  }

  private clearCooldownTimer(st: ServerState): void {
    if (st.cooldownTimer) clearTimeout(st.cooldownTimer);
    st.cooldownTimer = null;
  }

  private clearTimers(st: ServerState): void {
    this.clearReadTimer(st);
    this.clearCooldownTimer(st);
    st.pendingDiff = null;
  }
}

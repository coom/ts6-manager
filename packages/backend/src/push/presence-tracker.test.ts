import { EventEmitter } from 'events';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MusicBotIdentity } from '../discord/member-count.js';
import { PresenceTracker, PRESENCE_TIMING, type PresenceChange } from './presence-tracker.js';

const ID = 1;
const EMPTY = { joined: [], left: [] };

interface Client {
  clid: string;
  client_type: string;
  client_nickname: string;
}

const human = (clid: string, name: string): Client => ({ clid, client_type: '0', client_nickname: name });

function setup(initial: Client[]) {
  const state = { list: [...initial] };
  const readClientList = vi.fn(async (_id: number): Promise<unknown> => state.list.map((c) => ({ ...c })));
  const onChange = vi.fn<(change: PresenceChange) => void>();
  const botIdentity = (_id: number): MusicBotIdentity => ({ clids: new Set(), nicknames: new Set() });
  const tracker = new PresenceTracker({ readClientList, botIdentity, onChange });
  const bridge = new EventEmitter();
  tracker.attach(bridge);
  const enter = (configId = ID, sid = 1) => bridge.emit('tsEvent', configId, sid, 'notifycliententerview', {});
  const leave = (configId = ID, sid = 1) => bridge.emit('tsEvent', configId, sid, 'notifyclientleftview', {});
  return { state, readClientList, onChange, tracker, bridge, enter, leave };
}

/** Watch the server and let the immediate baseline read settle. */
async function watched(initial: Client[]) {
  const ctx = setup(initial);
  ctx.tracker.watch(ID);
  await vi.advanceTimersByTimeAsync(0);
  return ctx;
}

describe('PresenceTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('watch takes a silent baseline', async () => {
    const { onChange } = await watched([human('1', 'A'), human('2', 'B')]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ configId: ID, count: 2, silent: true, diff: EMPTY, at: expect.any(Date) });
  });

  it('debounces a burst into one change', async () => {
    const { state, readClientList, onChange, enter } = await watched([human('1', 'A'), human('2', 'B')]);
    readClientList.mockClear();
    state.list.push(human('3', 'C'));
    enter();
    await vi.advanceTimersByTimeAsync(500);
    state.list.push(human('4', 'D'));
    enter();
    await vi.advanceTimersByTimeAsync(500);
    state.list.push(human('5', 'E'));
    enter();
    await vi.advanceTimersByTimeAsync(3500);
    expect(readClientList).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({
      configId: ID,
      count: 5,
      silent: false,
      diff: { joined: ['C', 'D', 'E'], left: [] },
      at: expect.any(Date),
    });
  });

  it('never delays past maxDelayMs', async () => {
    const { readClientList, enter } = await watched([human('1', 'A')]);
    readClientList.mockClear();
    const start = Date.now();
    let firstReadAt: number | null = null;
    readClientList.mockImplementation(async () => {
      firstReadAt ??= Date.now() - start;
      return [human('1', 'A')];
    });
    for (let t = 0; t < 10000; t += 1500) {
      enter();
      await vi.advanceTimersByTimeAsync(1500);
    }
    expect(firstReadAt).not.toBeNull();
    expect(firstReadAt!).toBeLessThanOrEqual(PRESENCE_TIMING.maxDelayMs);
  });

  it('merges changes inside the cooldown', async () => {
    const { state, onChange, enter } = await watched([human('1', 'A')]);
    // Change A, emitted right away (no previous notification).
    state.list.push(human('2', 'B'));
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs);
    expect(onChange).toHaveBeenCalledTimes(2);
    const t = Date.now();
    // Two more changes inside the cooldown.
    await vi.advanceTimersByTimeAsync(1000);
    state.list.push(human('3', 'C'));
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs);
    state.list.splice(0, 1);
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs);
    expect(onChange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(t + PRESENCE_TIMING.cooldownMs - Date.now() - 1);
    expect(onChange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenLastCalledWith({
      configId: ID,
      count: 2,
      silent: false,
      diff: { joined: ['C'], left: ['A'] },
      at: expect.any(Date),
    });
  });

  it('stamps each change with the time its snapshot was read', async () => {
    const { state, readClientList, onChange, enter } = await watched([human('1', 'A')]);
    expect(onChange.mock.calls[0][0].at).toEqual(new Date(Date.now()));
    // A read that takes 300 ms: the stamp is its completion time.
    state.list.push(human('2', 'B'));
    readClientList.mockImplementationOnce(
      () => new Promise((r) => setTimeout(() => r(state.list.map((c) => ({ ...c }))), 300)),
    );
    const t0 = Date.now();
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs + 300);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].at).toEqual(new Date(t0 + PRESENCE_TIMING.debounceMs + 300));
    // A change merged in the cooldown carries the time of its read, not of the flush.
    state.list.push(human('3', 'C'));
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs);
    const readAt = Date.now();
    expect(onChange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.cooldownMs);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange.mock.calls[2][0].diff).toEqual({ joined: ['C'], left: [] });
    expect(onChange.mock.calls[2][0].at).toEqual(new Date(readAt));
    expect(Date.now()).toBeGreaterThan(readAt);
  });

  it('reconnect inside the cooldown emits nothing', async () => {
    const { state, onChange, enter, leave } = await watched([human('1', 'A'), human('2', 'B')]);
    state.list.push(human('3', 'C'));
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs);
    expect(onChange).toHaveBeenCalledTimes(2);
    // A leaves, then comes back with a new clid, in two separate reads.
    state.list.splice(0, 1);
    leave();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.debounceMs);
    state.list.push(human('7', 'A'));
    enter();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.cooldownMs * 2);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('rebaselines silently after sshDisconnected', async () => {
    const { state, onChange, bridge } = await watched([human('1', 'A'), human('2', 'B')]);
    bridge.emit('sshDisconnected', ID, 1);
    state.list = [human('11', 'A'), human('12', 'B'), human('13', 'C')];
    bridge.emit('sshConnected', ID, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({ configId: ID, count: 3, silent: true, diff: EMPTY, at: expect.any(Date) });
  });

  it('rebaselines after 3 read failures', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { state, readClientList, onChange, bridge } = await watched([human('1', 'A')]);
    readClientList.mockRejectedValueOnce(new Error('down'));
    readClientList.mockRejectedValueOnce(new Error('down'));
    readClientList.mockRejectedValueOnce(new Error('down'));
    for (let i = 0; i < 3; i++) {
      bridge.emit('sshConnected', ID, 1);
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(onChange).toHaveBeenCalledTimes(1);
    state.list = [human('1', 'A'), human('2', 'B')];
    bridge.emit('sshConnected', ID, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({ configId: ID, count: 2, silent: true, diff: EMPTY, at: expect.any(Date) });
  });

  it('rebaselines when the last good read is stale', async () => {
    const { state, onChange, bridge } = await watched([human('1', 'A')]);
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.staleMs + 1);
    state.list.push(human('2', 'B'));
    bridge.emit('sshConnected', ID, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({ configId: ID, count: 2, silent: true, diff: EMPTY, at: expect.any(Date) });
  });

  it('read failure keeps state and emits nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { readClientList, onChange, tracker, bridge } = await watched([human('1', 'A'), human('2', 'B')]);
    const before = tracker.getState(ID);
    readClientList.mockRejectedValueOnce(new Error('down'));
    await vi.advanceTimersByTimeAsync(10);
    bridge.emit('sshConnected', ID, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(tracker.getState(ID)).toEqual(before);
    expect(before.count).toBe(2);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('[Presence]');
  });

  it('unwatch cancels pending timers', async () => {
    const { state, readClientList, onChange, tracker, enter } = await watched([human('1', 'A')]);
    readClientList.mockClear();
    state.list.push(human('2', 'B'));
    enter();
    tracker.unwatch(ID);
    await vi.advanceTimersByTimeAsync(10000);
    expect(readClientList).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(tracker.isWatched(ID)).toBe(false);
  });

  it('ignores events for sid other than 1 and for unwatched servers', async () => {
    const { readClientList, onChange, enter, leave, bridge } = await watched([human('1', 'A')]);
    readClientList.mockClear();
    enter(ID, 2);
    leave(ID, 2);
    enter(99, 1);
    bridge.emit('sshDisconnected', ID, 2);
    bridge.emit('sshConnected', ID, 2);
    bridge.emit('sshConnected', 99, 1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(readClientList).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('getState returns null count before the first good read', async () => {
    const { tracker, readClientList } = setup([human('1', 'A')]);
    expect(tracker.getState(ID)).toEqual({ count: null, updatedAt: null });
    readClientList.mockImplementationOnce(() => new Promise(() => {}));
    tracker.watch(ID);
    await vi.advanceTimersByTimeAsync(0);
    expect(tracker.getState(ID)).toEqual({ count: null, updatedAt: null });
  });

  it('getState reports the count and time of the last good read', async () => {
    const { tracker } = await watched([human('1', 'A'), human('2', 'B')]);
    expect(tracker.getState(ID)).toEqual({ count: 2, updatedAt: new Date(Date.now()) });
  });

  it('watch on an already watched server takes a fresh silent baseline', async () => {
    const { state, readClientList, onChange, tracker, enter } = await watched([human('1', 'A')]);
    state.list.push(human('2', 'B'));
    enter();
    readClientList.mockClear();
    tracker.watch(ID);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({ configId: ID, count: 2, silent: true, diff: EMPTY, at: expect.any(Date) });
    // The debounce timer of the old state was cancelled.
    await vi.advanceTimersByTimeAsync(10000);
    expect(readClientList).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(2);
    // Same count, fresh state: a re-watch still emits its baseline.
    tracker.watch(ID);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenLastCalledWith({ configId: ID, count: 2, silent: true, diff: EMPTY, at: expect.any(Date) });
  });

  it('never runs two reads of one server at once', async () => {
    const { readClientList, bridge } = await watched([human('1', 'A')]);
    readClientList.mockClear();
    let release!: (v: unknown) => void;
    readClientList.mockImplementationOnce(() => new Promise((r) => (release = r)));
    bridge.emit('sshConnected', ID, 1);
    bridge.emit('sshConnected', ID, 1);
    bridge.emit('sshConnected', ID, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(readClientList).toHaveBeenCalledTimes(1);
    release([human('1', 'A')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(readClientList).toHaveBeenCalledTimes(2);
  });

  it('resync interval reads every watched server', async () => {
    const { readClientList, tracker } = await watched([human('1', 'A')]);
    tracker.watch(2);
    await vi.advanceTimersByTimeAsync(0);
    readClientList.mockClear();
    tracker.start();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.resyncMs);
    expect(readClientList.mock.calls.map((c) => c[0]).sort()).toEqual([1, 2]);
    tracker.stop();
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMING.resyncMs * 2);
    expect(readClientList).toHaveBeenCalledTimes(2);
  });

  it('survives an onChange that throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { state, onChange, tracker, bridge } = setup([human('1', 'A')]);
    onChange.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    tracker.watch(ID);
    await vi.advanceTimersByTimeAsync(0);
    expect(error.mock.calls[0][0]).toContain('[Presence]');
    state.list.push(human('2', 'B'));
    bridge.emit('sshConnected', ID, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenLastCalledWith({
      configId: ID,
      count: 2,
      silent: false,
      diff: { joined: ['B'], left: [] },
      at: expect.any(Date),
    });
  });
});

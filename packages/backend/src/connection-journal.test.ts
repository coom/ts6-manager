import { describe, it, expect, vi } from 'vitest';
import { ConnectionJournal, computeWatchSet } from './connection-journal.js';

const row = (id: number, over: Record<string, unknown> = {}) => ({
  id, enabled: true, sshUsername: 'u', sshPassword: 'p', ...over,
});

function makeJournal(batches: Array<ReturnType<typeof row>[]>) {
  let call = 0;
  const prisma = {
    tsServerConfig: { findMany: vi.fn(async () => batches[Math.min(call++, batches.length - 1)]) },
  };
  const journal = new ConnectionJournal(prisma as any, {} as any, { getAllBots: () => [] } as any);
  const bridge = {
    connectServer: vi.fn().mockResolvedValue(undefined),
    disconnectServer: vi.fn().mockResolvedValue(undefined),
    destroy: vi.fn(),
  };
  (journal as any).eventBridge = bridge;
  const listener = { watch: vi.fn(), unwatch: vi.fn() };
  journal.setWatchListener(listener);
  return { journal, bridge, listener };
}

describe('computeWatchSet', () => {
  it('keeps enabled servers with SSH user and password', () => {
    const set = computeWatchSet([
      row(1, { enabled: false }),
      row(2, { sshUsername: null }),
      row(3, { sshPassword: null }),
      row(4),
    ]);
    expect(set).toEqual(new Set([4]));
  });
});

describe('ConnectionJournal.syncServers', () => {
  it('connects new and disconnects removed servers', async () => {
    const { journal, bridge, listener } = makeJournal([[row(1), row(2)], [row(1)]]);
    await journal.syncServers();
    expect(bridge.connectServer).toHaveBeenCalledWith(1, 1);
    expect(bridge.connectServer).toHaveBeenCalledWith(2, 1);
    expect(listener.watch).toHaveBeenCalledWith(2);
    await journal.syncServers();
    expect(bridge.disconnectServer).toHaveBeenCalledWith(2, 1);
    expect(bridge.disconnectServer).not.toHaveBeenCalledWith(1, 1);
    expect(listener.unwatch).toHaveBeenCalledWith(2);
    expect(listener.watch).toHaveBeenCalledTimes(2);
  });

  it('reconnects an already watched server only for reconnectId', async () => {
    const { journal, bridge, listener } = makeJournal([[row(1), row(2)]]);
    await journal.syncServers();
    bridge.connectServer.mockClear();
    listener.watch.mockClear();
    await journal.syncServers(2);
    expect(bridge.disconnectServer).toHaveBeenCalledWith(2, 1);
    expect(bridge.connectServer).toHaveBeenCalledTimes(1);
    expect(bridge.connectServer).toHaveBeenCalledWith(2, 1);
    expect(listener.watch).toHaveBeenCalledTimes(1);
    expect(listener.watch).toHaveBeenCalledWith(2);
  });

  it('serializes overlapping calls and works without a listener', async () => {
    const { journal, bridge } = makeJournal([[row(1)]]);
    (journal as any).watchListener = null;
    let active = 0; let maxActive = 0;
    (journal as any).prisma.tsServerConfig.findMany = vi.fn(async () => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return [row(1)];
    });
    await Promise.all([journal.syncServers(1), journal.syncServers(1)]);
    expect(maxActive).toBe(1);
    expect(bridge.connectServer).toHaveBeenCalledTimes(2);
  });

  it('does not wait for a slow connect', async () => {
    const { journal, bridge, listener } = makeJournal([[row(1)]]);
    bridge.connectServer.mockReturnValue(new Promise(() => {}));
    await journal.syncServers();
    expect(listener.watch).toHaveBeenCalledWith(1);
  });

  it('a second sync is not blocked by a hanging connect', async () => {
    const { journal, bridge, listener } = makeJournal([[row(1)], [row(1), row(2)]]);
    bridge.connectServer.mockReturnValueOnce(new Promise(() => {}));
    await journal.syncServers();
    await journal.syncServers();
    expect(listener.watch).toHaveBeenCalledWith(2);
    expect(bridge.connectServer).toHaveBeenCalledWith(2, 1);
  });
});

describe('ConnectionJournal.start', () => {
  it('still watches the servers when the purge fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { journal, bridge, listener } = makeJournal([[row(1)]]);
    (journal as any).prisma.appSetting = { findUnique: vi.fn().mockRejectedValue(new Error('db locked')) };
    await journal.start();
    expect(bridge.connectServer).toHaveBeenCalledWith(1, 1);
    expect(listener.watch).toHaveBeenCalledWith(1);
    expect(error.mock.calls[0][0]).toContain('[Journal] Purge failed');
    await journal.stop();
    error.mockRestore();
  });
});

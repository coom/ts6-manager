import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { EventBridge } from './event-bridge.js';
import { SshQueryClient } from './ssh-query-client.js';

const config = { id: 7, host: 'ts.example', sshPort: 10022, sshUsername: 'u', sshPassword: 'p', sshHostKeyFp: null };

/** Bridge whose config reads wait until `release()`; SSH connects are stubbed. */
function setup() {
  const releases: Array<() => void> = [];
  const findUnique = vi.fn(() => new Promise((r) => releases.push(() => r(config))));
  const prisma = { tsServerConfig: { findUnique } } as unknown as PrismaClient;
  const connect = vi.spyOn(SshQueryClient.prototype, 'connect').mockResolvedValue(undefined);
  vi.spyOn(SshQueryClient.prototype, 'destroy').mockImplementation(() => {});
  const release = () => releases.splice(0).forEach((r) => r());
  return { bridge: new EventBridge(prisma), findUnique, connect, release };
}

describe('EventBridge.connectServer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates one client for two overlapping calls on the same key', async () => {
    const { bridge, findUnique, connect, release } = setup();
    const first = bridge.connectServer(7, 1);
    const second = bridge.connectServer(7, 1);
    release();
    await Promise.all([first, second]);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(bridge.getConnectedKeys()).toEqual(['7:1']);
    // Once settled, a later call still sees the stored client.
    await bridge.connectServer(7, 1);
    expect(connect).toHaveBeenCalledTimes(1);
    bridge.destroy();
  });

  it('drops a connect that was pending when the server was disconnected', async () => {
    const { bridge, connect, release } = setup();
    const pending = bridge.connectServer(7, 1);
    await bridge.disconnectServer(7, 1);
    release();
    await pending;
    expect(connect).not.toHaveBeenCalled();
    expect(bridge.getConnectedKeys()).toEqual([]);
    bridge.destroy();
  });
});

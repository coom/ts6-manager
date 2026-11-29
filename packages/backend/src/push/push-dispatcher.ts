import type { PrismaClient } from '../../generated/prisma/index.js';
import type { FcmSender, SendResult } from './fcm.js';
import { isEmptyDiff } from './presence-diff.js';
import { buildFcmMessage, buildPresenceData } from './presence-message.js';
import type { PresenceChange } from './presence-tracker.js';
import { resolveRecipients } from './recipients.js';

function tail(token: string): string {
  return `...${token.slice(-6)}`;
}

export class PushDispatcher {
  constructor(
    private prisma: PrismaClient,
    private sender: FcmSender,
  ) {}

  private async deleteDevice(deviceId: number, token: string): Promise<void> {
    try {
      await this.prisma.pushDevice.delete({ where: { id: deviceId } });
    } catch (err) {
      console.error(`[Push] could not delete invalid device ${tail(token)}:`, (err as Error).message);
    }
  }

  private async sendOne(token: string, data: Record<string, string>): Promise<SendResult> {
    try {
      return await this.sender.send(buildFcmMessage(token, data));
    } catch (err) {
      console.error(`[Push] send to ${tail(token)} failed:`, (err as Error).message);
      return 'error';
    }
  }

  async dispatch(change: PresenceChange): Promise<void> {
    if (!(await this.sender.isReady())) return;
    const config = await this.prisma.tsServerConfig.findUnique({
      where: { id: change.configId },
      select: { name: true },
    });
    if (!config) return;

    const recipients = await resolveRecipients(this.prisma, change.configId);
    const ts = new Date();
    const hasNames = !isEmptyDiff(change.diff);
    let ok = 0;
    let invalid = 0;
    let failed = 0;
    for (const r of recipients) {
      const data = buildPresenceData({
        type: 'presence',
        serverConfigId: change.configId,
        serverName: config.name,
        count: change.count,
        diff: change.diff,
        notify: !change.silent && !r.muted && hasNames,
        ts,
      });
      const result = await this.sendOne(r.token, data);
      if (result === 'ok') ok++;
      else if (result === 'invalid-token') {
        invalid++;
        await this.deleteDevice(r.deviceId, r.token);
      } else failed++;
    }
    console.log(`[Push] server ${change.configId}: ${ok} sent, ${invalid} invalid, ${failed} failed`);
  }

  async sendTest(userId: number): Promise<number> {
    if (!(await this.sender.isReady())) return 0;
    const devices = await this.prisma.pushDevice.findMany({ where: { userId } });
    const data = buildPresenceData({
      type: 'test',
      serverConfigId: 0,
      serverName: 'TS6 Manager',
      count: 1,
      diff: { joined: ['Test'], left: [] },
      notify: true,
      ts: new Date(),
    });
    let ok = 0;
    for (const d of devices) {
      const result = await this.sendOne(d.fcmToken, data);
      if (result === 'ok') ok++;
      else if (result === 'invalid-token') await this.deleteDevice(d.id, d.fcmToken);
    }
    return ok;
  }
}

import type { PrismaClient } from '../../generated/prisma/index.js';
import { parseMutedIds } from './presence-message.js';

export interface Recipient {
  deviceId: number;
  token: string;
  muted: boolean;
}

export async function resolveRecipients(
  prisma: PrismaClient,
  configId: number,
): Promise<Recipient[]> {
  const devices = await prisma.pushDevice.findMany({
    include: {
      user: {
        select: {
          enabled: true,
          role: true,
          serverAccess: { where: { serverConfigId: configId } },
        },
      },
    },
  });
  return devices
    .filter((d) => d.user.enabled && (d.user.role === 'admin' || d.user.serverAccess.length > 0))
    .map((d) => ({
      deviceId: d.id,
      token: d.fcmToken,
      muted: parseMutedIds(d.mutedServerIds).includes(configId),
    }));
}

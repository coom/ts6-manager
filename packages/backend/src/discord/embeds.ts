import type { QueueItem } from '../voice/playlist/queue.js';
import { chunkLyrics } from '../voice/lyrics.js';

/**
 * Pure Discord embed builders (plain APIEmbed-compatible objects), kept free
 * of discord.js so they can be unit-tested.
 */

const COLORS = {
  green: 0x2ecc71,
  red: 0xe74c3c,
  blue: 0x3498db,
  purple: 0x9b59b6,
};

export interface ServerStats {
  serverName: string;
  onlineUsers: number;
  maxClients: number;
  channelCount: number;
  uptime: number; // seconds
  bandwidthIn: number; // bytes/s
  bandwidthOut: number; // bytes/s
}

export function clientConnectedEmbed(nickname: string) {
  return {
    color: COLORS.green,
    description: `🟢 **${nickname}** s'est connecté`,
    timestamp: new Date().toISOString(),
  };
}

export function clientDisconnectedEmbed(nickname: string) {
  return {
    color: COLORS.red,
    description: `🔴 **${nickname}** s'est déconnecté`,
    timestamp: new Date().toISOString(),
  };
}

/** Green/red status emoji for a join/leave action (the {action} variable). */
export function actionEmoji(kind: 'join' | 'leave'): string {
  return kind === 'join' ? '🟢' : '🔴';
}

/** Channel join/leave notification (embed style) from an already-rendered message. */
export function channelPresenceEmbed(message: string, kind: 'join' | 'leave') {
  return {
    color: kind === 'join' ? COLORS.green : COLORS.red,
    description: message,
    timestamp: new Date().toISOString(),
  };
}

/** Render a notification template, substituting {user}, {channel}, {TotalMembersOfChannel} and {action}. */
export function renderTemplate(template: string, vars: { user: string; channel: string; totalMembers: number; action: string }): string {
  return template
    .replace(/\{\{?\s*action\s*\}?\}/gi, vars.action)
    .replace(/\{\{?\s*user\s*\}?\}/gi, vars.user)
    .replace(/\{\{?\s*(channel|canal)\s*\}?\}/gi, vars.channel)
    .replace(/\{\{?\s*(TotalMembersOfChannel|totalMembers|members)\s*\}?\}/gi, String(vars.totalMembers))
    .trim();
}

export const DEFAULT_JOIN_TEMPLATE = '{action} {user} a rejoint le canal {channel} du TeamSpeak ({TotalMembersOfChannel} connectés)';
export const DEFAULT_LEAVE_TEMPLATE = '{action} {user} a quitté le canal {channel} du TeamSpeak ({TotalMembersOfChannel} connectés)';

export const DEFAULT_AWAY_TEMPLATE = '💤 {user} est passé AFK';
export const DEFAULT_BACK_TEMPLATE = '✅ {user} est de retour';

/** AFK status notification (embed style) from an already-rendered message. */
export function awayStatusEmbed(message: string, isAway: boolean) {
  return {
    color: isAway ? COLORS.purple : COLORS.green,
    description: message,
    timestamp: new Date().toISOString(),
  };
}

export function nowPlayingEmbed(botName: string, item: { title: string; artist?: string; duration?: number }) {
  const artist = item.artist && item.artist !== 'Unknown' ? `${item.artist} — ` : '';
  return {
    color: COLORS.purple,
    description: `🎵 **${botName}** joue : ${artist}**${item.title}**${item.duration ? ` \`[${formatDuration(item.duration)}]\`` : ''}`,
  };
}

export function statsEmbed(stats: ServerStats) {
  return {
    color: COLORS.blue,
    title: `📊 ${stats.serverName}`,
    fields: [
      { name: 'En ligne', value: `${stats.onlineUsers} / ${stats.maxClients}`, inline: true },
      { name: 'Canaux', value: String(stats.channelCount), inline: true },
      { name: 'Uptime', value: formatUptime(stats.uptime), inline: true },
      { name: 'Bande passante', value: `↓ ${formatBytes(stats.bandwidthIn)}/s  ↑ ${formatBytes(stats.bandwidthOut)}/s`, inline: false },
    ],
    timestamp: new Date().toISOString(),
  };
}

export function queueEmbed(items: QueueItem[], currentIndex: number) {
  if (items.length === 0) {
    return { color: COLORS.blue, description: 'La file est vide.' };
  }
  const lines = items.slice(0, 15).map((item, i) => {
    const marker = i === currentIndex ? '▶ ' : '';
    const artist = item.artist ? `${item.artist} — ` : '';
    const dur = item.duration ? ` \`[${formatDuration(item.duration)}]\`` : '';
    return `${marker}**${i + 1}.** ${artist}${item.title}${dur}`;
  });
  if (items.length > 15) lines.push(`… et ${items.length - 15} de plus`);
  return {
    color: COLORS.blue,
    title: `File d'attente (${items.length} piste${items.length > 1 ? 's' : ''})`,
    description: lines.join('\n'),
  };
}

const EMBED_DESCRIPTION_MAX = 4096;

/** Escape Discord markdown characters in a nickname. */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\*_~`|>[\]<]/g, '\\$&');
}

/** Truncation footer, singular for one hidden nickname. */
function whoFooter(hidden: number): string {
  return `… et ${hidden} autre${hidden > 1 ? 's' : ''}`;
}

/** Ephemeral "who is connected" embed: count in the title, one nickname per line. */
export function whoEmbed(nicknames: string[]) {
  const n = nicknames.length;
  const title = `👥 ${n} personne${n > 1 ? 's' : ''} connectée${n > 1 ? 's' : ''}`;
  if (n === 0) {
    return { color: COLORS.blue, title, description: "Personne n'est connecté.", timestamp: new Date().toISOString() };
  }
  const lines = nicknames.map((name) => `• ${escapeMarkdown(name)}`);
  let description = lines.join('\n');
  if (description.length > EMBED_DESCRIPTION_MAX) {
    const shown: string[] = [];
    let used = 0;
    for (let i = 0; i < lines.length; i++) {
      const footer = whoFooter(lines.length - i - 1);
      const next = used + (shown.length ? 1 : 0) + lines[i].length;
      // keep room for the footer line once this line is added
      if (next + 1 + footer.length > EMBED_DESCRIPTION_MAX) break;
      shown.push(lines[i]);
      used = next;
    }
    description = [...shown, whoFooter(lines.length - shown.length)].join('\n');
  }
  return { color: COLORS.blue, title, description, timestamp: new Date().toISOString() };
}

/** Ephemeral help embed built from the registered slash command definitions (the help commands themselves are hidden). */
export function commandsHelpEmbed(
  cmds: ReadonlyArray<{ name: string; description: string; options?: ReadonlyArray<{ name: string; required?: boolean }> }>,
) {
  const description = cmds
    .filter((c) => c.name !== 'commands' && c.name !== 'commandes')
    .map((c) => {
      const opts = (c.options ?? []).map((o) => (o.required === true ? ` <${o.name}>` : ` [${o.name}]`)).join('');
      return `\`/${c.name}${opts}\` — ${c.description}`;
    })
    .join('\n');
  return { color: COLORS.blue, title: '📖 Commandes disponibles', description };
}

export function lyricsEmbeds(artist: string, title: string, lyrics: string) {
  const heading = `🎤 ${artist ? `${artist} — ` : ''}${title}`;
  return chunkLyrics('', lyrics, 4096).map((chunk, i) => ({
    color: COLORS.purple,
    ...(i === 0 ? { title: heading } : {}),
    description: chunk,
  }));
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}j ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${bytes} o`;
}

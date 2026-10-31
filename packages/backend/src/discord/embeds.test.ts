import { describe, it, expect } from 'vitest';
import {
  awayStatusEmbed,
  clientConnectedEmbed,
  clientDisconnectedEmbed,
  nowPlayingEmbed,
  statsEmbed,
  queueEmbed,
  lyricsEmbeds,
  whoEmbed,
  commandsHelpEmbed,
  formatDuration,
  formatUptime,
  formatBytes,
  renderTemplate,
  DEFAULT_JOIN_TEMPLATE,
  DEFAULT_AWAY_TEMPLATE,
  DEFAULT_BACK_TEMPLATE,
} from './embeds.js';

describe('discord embeds', () => {
  it('connect/disconnect embeds carry the nickname', () => {
    expect(clientConnectedEmbed('Guillaume').description).toContain('**Guillaume**');
    expect(clientDisconnectedEmbed('Guillaume').description).toContain('**Guillaume**');
  });

  it('now-playing embed hides an unknown artist', () => {
    const withArtist = nowPlayingEmbed('DJ Bot', { title: 'Song', artist: 'Artist', duration: 65 });
    expect(withArtist.description).toContain('Artist — ');
    expect(withArtist.description).toContain('[1:05]');

    const noArtist = nowPlayingEmbed('DJ Bot', { title: 'Song', artist: 'Unknown' });
    expect(noArtist.description).not.toContain('Unknown');
  });

  it('stats embed exposes the four fields', () => {
    const embed = statsEmbed({
      serverName: 'My TS', onlineUsers: 5, maxClients: 32, channelCount: 12,
      uptime: 90061, bandwidthIn: 2048, bandwidthOut: 1048576,
    });
    expect(embed.title).toContain('My TS');
    expect(embed.fields.map((f) => f.value)).toEqual(
      expect.arrayContaining(['5 / 32', '12', '1j 1h 1m', '↓ 2.0 Ko/s  ↑ 1.0 Mo/s'])
    );
  });

  it('queue embed marks the current track and truncates at 15', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: String(i), title: `Track ${i}`, filePath: '', source: 'youtube' as const,
    }));
    const embed = queueEmbed(items, 2);
    expect(embed.description).toContain('▶ **3.** Track 2');
    expect(embed.description).toContain('… et 5 de plus');
  });

  it('renders join/leave templates with action, user, channel and member count', () => {
    const out = renderTemplate(DEFAULT_JOIN_TEMPLATE, { user: 'Alice', channel: 'Lobby', totalMembers: 3, action: '🟢' });
    expect(out).toBe('🟢 Alice a rejoint le canal Lobby du TeamSpeak (3 connectés)');
    // custom template, all tokens incl. the {{...}} form and aliases
    expect(renderTemplate('{action} {user}/{channel}/{{TotalMembersOfChannel}}', { user: 'Bob', channel: 'X', totalMembers: 7, action: '🔴' }))
      .toBe('🔴 Bob/X/7');
  });

  it('formatters', () => {
    expect(formatDuration(125)).toBe('2:05');
    expect(formatUptime(3660)).toBe('1h 1m');
    expect(formatBytes(512)).toBe('512 o');
  });
});

describe('awayStatusEmbed', () => {
  it('colore en violet et garde le message quand AFK', () => {
    const e = awayStatusEmbed('Bob est passé AFK', true);
    expect(e.color).toBe(0x9b59b6);
    expect(e.description).toBe('Bob est passé AFK');
    expect(typeof e.timestamp).toBe('string');
  });

  it('colore en vert quand de retour', () => {
    const e = awayStatusEmbed('Bob est de retour', false);
    expect(e.color).toBe(0x2ecc71);
  });
});

describe('templates AFK par défaut', () => {
  it('rend le template away avec le pseudo', () => {
    const msg = renderTemplate(DEFAULT_AWAY_TEMPLATE, { user: 'Bob', channel: 'Lobby', totalMembers: 3, action: '💤' });
    expect(msg).toBe('💤 Bob est passé AFK');
  });

  it('rend le template back avec le pseudo', () => {
    const msg = renderTemplate(DEFAULT_BACK_TEMPLATE, { user: 'Bob', channel: 'Lobby', totalMembers: 3, action: '✅' });
    expect(msg).toBe('✅ Bob est de retour');
  });
});

describe('whoEmbed', () => {
  it('liste vide', () => {
    const e = whoEmbed([]);
    expect(e.title).toBe('👥 0 personne connectée');
    expect(e.description).toBe("Personne n'est connecté.");
    expect(e.color).toBe(0x3498db);
  });

  it('singulier et pluriel du titre', () => {
    expect(whoEmbed(['A']).title).toBe('👥 1 personne connectée');
    expect(whoEmbed(['A', 'B']).title).toBe('👥 2 personnes connectées');
  });

  it('préfixe chaque pseudo par "• "', () => {
    expect(whoEmbed(['Alice', 'Bob']).description).toBe('• Alice\n• Bob');
  });

  it('échappe le markdown Discord', () => {
    expect(whoEmbed(['a*b_c']).description).toBe('• a\\*b\\_c');
  });

  it('échappe liens masqués et mentions', () => {
    expect(whoEmbed(['[a](https://x.y)']).description).toBe('• \\[a\\](https://x.y)');
    expect(whoEmbed(['<@&123>']).description).toBe('• \\<@&123\\>');
  });

  // Checks the cut is tight: limit respected, N consistent, and the next
  // line would not have fit alongside the footer.
  function checkTruncation(names: string[], escaped: (n: string) => string) {
    const e = whoEmbed(names);
    expect(e.description.length).toBeLessThanOrEqual(4096);
    const lines = e.description.split('\n');
    const shown = lines.length - 1;
    const m = lines[shown].match(/^… et (\d+) autres?$/);
    expect(m).not.toBeNull();
    const hidden = Number(m![1]);
    expect(hidden + shown).toBe(names.length);
    expect(lines[shown]).toBe(`… et ${hidden} autre${hidden > 1 ? 's' : ''}`);
    const nextLine = `• ${escaped(names[shown])}`;
    const nextFooter = `… et ${hidden - 1} autre${hidden - 1 > 1 ? 's' : ''}`;
    const without = lines.slice(0, shown).join('\n');
    expect(without.length + 1 + nextLine.length + 1 + nextFooter.length).toBeGreaterThan(4096);
    return e;
  }

  it('tronque sous 4096 caractères avec "… et N autres", liste remplie au maximum', () => {
    const names = Array.from({ length: 300 }, (_, i) => String(i).padStart(30, 'x'));
    checkTruncation(names, (n) => n);
  });

  it('tronque quand c\'est l\'échappement qui fait déborder', () => {
    const names = Array.from({ length: 100 }, () => '*'.repeat(30));
    checkTruncation(names, (n) => n.replace(/\*/g, '\\*'));
  });

  it('tronque avec des pseudos non ASCII', () => {
    const names = Array.from({ length: 300 }, (_, i) => `😀é${i}`.padEnd(25, 'é'));
    checkTruncation(names, (n) => n);
  });

  it('accorde le pied au singulier : "… et 1 autre"', () => {
    // 4096 chars exactly cannot hold 1 more line: find a size with hidden = 1
    for (let len = 20; len < 200; len++) {
      const count = Math.floor(4096 / (len + 3)) + 1;
      const names = Array.from({ length: count }, () => 'x'.repeat(len));
      const d = whoEmbed(names).description;
      if (d.endsWith('… et 1 autre')) {
        expect(d.length).toBeLessThanOrEqual(4096);
        return;
      }
    }
    throw new Error('no N=1 case found');
  });

  it('pas de ligne finale quand tout tient', () => {
    expect(whoEmbed(['A', 'B']).description).toBe('• A\n• B');
  });
});

describe('lyricsEmbeds', () => {
  it('puts the 🎤 title on the first embed only', () => {
    const embeds = lyricsEmbeds('Queen', 'Bohemian Rhapsody', 'line\n'.repeat(1000));
    expect(embeds.length).toBeGreaterThan(1);
    expect(embeds[0].title).toBe('🎤 Queen — Bohemian Rhapsody');
    expect(embeds[1].title).toBeUndefined();
  });

  it('keeps every description within the 4096-char embed limit', () => {
    const embeds = lyricsEmbeds('A', 'B', 'x'.repeat(10_000));
    for (const e of embeds) expect(e.description.length).toBeLessThanOrEqual(4096);
  });

  it('omits the artist when unknown', () => {
    const embeds = lyricsEmbeds('', 'Title', 'some lyrics');
    expect(embeds[0].title).toBe('🎤 Title');
  });
});

describe('commandsHelpEmbed', () => {
  it('shows a required option as <name>', () => {
    const e = commandsHelpEmbed([{ name: 'play', description: 'Jouer', options: [{ name: 'query', required: true }] }]);
    expect(e.description).toBe('`/play <query>` — Jouer');
  });

  it('shows an optional option as [name] (missing or false required)', () => {
    const e = commandsHelpEmbed([
      { name: 'lyrics', description: 'Paroles', options: [{ name: 'query' }] },
      { name: 'foo', description: 'Bar', options: [{ name: 'query', required: false }] },
    ]);
    expect(e.description).toBe('`/lyrics [query]` — Paroles\n`/foo [query]` — Bar');
  });

  it('renders a command without option', () => {
    expect(commandsHelpEmbed([{ name: 'stop', description: 'Arrêter la lecture' }]).description).toBe('`/stop` — Arrêter la lecture');
    expect(commandsHelpEmbed([{ name: 'stop', description: 'Arrêter', options: [] }]).description).toBe('`/stop` — Arrêter');
  });

  it('excludes commands and commandes', () => {
    const e = commandsHelpEmbed([
      { name: 'stop', description: 'A' },
      { name: 'commands', description: 'B' },
      { name: 'commandes', description: 'C' },
    ]);
    expect(e.description).toBe('`/stop` — A');
  });

  it('preserves input order', () => {
    const e = commandsHelpEmbed([
      { name: 'b', description: '1' },
      { name: 'a', description: '2' },
      { name: 'c', description: '3' },
    ]);
    expect(e.description.split('\n').map((l) => l.split('`')[1])).toEqual(['/b', '/a', '/c']);
  });

  it('has title and blue color', () => {
    const e = commandsHelpEmbed([]);
    expect(e.title).toBe('📖 Commandes disponibles');
    expect(e.color).toBe(0x3498db);
  });
});

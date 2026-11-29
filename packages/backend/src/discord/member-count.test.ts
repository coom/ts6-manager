import { describe, it, expect } from 'vitest';
import {
  isMusicBotClient,
  countChannelClients,
  listServerNicknames,
  stripCountSuffix,
  formatCountNickname,
  targetNickname,
  musicBotIdentityFor,
  type BotEntry,
  type MusicBotIdentity,
} from './member-count.js';

const bots = (clids: string[] = [], nicknames: string[] = []): MusicBotIdentity => ({
  clids: new Set(clids),
  nicknames: new Set(nicknames),
});

describe('isMusicBotClient', () => {
  it('reconnaît un music bot par son clid', () => {
    expect(isMusicBotClient('42', 'Peu importe', bots(['42']))).toBe(true);
  });

  it('reconnaît un music bot par son nickname (fenêtre de connexion)', () => {
    expect(isMusicBotClient('99', 'MusicBot', bots([], ['MusicBot']))).toBe(true);
  });

  it('ne matche pas un client ordinaire', () => {
    expect(isMusicBotClient('7', 'Guillaume', bots(['42'], ['MusicBot']))).toBe(false);
  });
});

describe('countChannelClients', () => {
  const list = [
    { clid: '1', cid: '5', client_type: '0', client_nickname: 'Alice' },
    { clid: '2', cid: '5', client_type: '0', client_nickname: 'Bob' },
    { clid: '3', cid: '5', client_type: '1', client_nickname: 'serveradmin' }, // query client
    { clid: '4', cid: '9', client_type: '0', client_nickname: 'Ailleurs' },   // other channel
    { clid: '42', cid: '5', client_type: '0', client_nickname: 'MusicBot' },  // music bot
  ];

  it('compte les vrais clients du canal, music bots exclus', () => {
    expect(countChannelClients(list, '5', bots(['42']))).toBe(2);
  });

  it('exclut aussi par nickname quand le clid est inconnu', () => {
    expect(countChannelClients(list, '5', bots([], ['MusicBot']))).toBe(2);
  });

  it('retourne 0 sur une réponse non-tableau', () => {
    expect(countChannelClients({ error: 'x' }, '5', bots())).toBe(0);
  });

  it('compte tout le serveur quand channelId est null, music bots exclus', () => {
    // Alice + Bob (cid 5) + Ailleurs (cid 9); query client et music bot exclus
    expect(countChannelClients(list, null, bots(['42']))).toBe(3);
  });

  it('exclut par nickname en mode serveur entier', () => {
    expect(countChannelClients(list, null, bots([], ['MusicBot']))).toBe(3);
  });

  it('retourne 0 en mode serveur entier sur une réponse non-tableau', () => {
    expect(countChannelClients({ error: 'x' }, null, bots())).toBe(0);
  });
});

describe('listServerNicknames', () => {
  const list = [
    { clid: '1', cid: '5', client_type: '0', client_nickname: 'bob' },
    { clid: '2', cid: '9', client_type: '0', client_nickname: 'Alice' },
    { clid: '3', cid: '5', client_type: '1', client_nickname: 'serveradmin' },
    { clid: '42', cid: '5', client_type: '0', client_nickname: 'DJ' },
    { clid: '43', cid: '5', client_type: '0', client_nickname: 'MusicBot' },
    { clid: '7', cid: '5', client_type: '0', client_nickname: '' },
    { clid: '8', cid: '5', client_type: '0', client_nickname: 'Charlie' },
  ];

  it('exclut les clients query et les music bots (clid et pseudo), trie sans casse, avec repli', () => {
    expect(listServerNicknames(list, bots(['42'], ['MusicBot']))).toEqual([
      'Alice', 'bob', 'Charlie', 'Client #7',
    ]);
  });

  it('trie sans tenir compte des accents ni de la casse', () => {
    const l = ['émile', 'Eva', 'adam'].map((n, i) => ({ clid: String(i + 1), client_type: '0', client_nickname: n }));
    expect(listServerNicknames(l, bots())).toEqual(['adam', 'émile', 'Eva']);
  });

  it('retourne [] sur une entrée non-tableau', () => {
    expect(listServerNicknames({ error: 'x' }, bots())).toEqual([]);
  });
});

describe('stripCountSuffix', () => {
  it('retire un suffixe " (N)" final', () => {
    expect(stripCountSuffix('E-Odyssey (4)')).toBe('E-Odyssey');
  });

  it('laisse un nom sans suffixe intact', () => {
    expect(stripCountSuffix('E-Odyssey')).toBe('E-Odyssey');
  });

  it('ne retire pas une parenthèse non numérique', () => {
    expect(stripCountSuffix('Team (FR)')).toBe('Team (FR)');
  });
});

describe('formatCountNickname', () => {
  it('affiche "Base (N)" quand N ≥ 1', () => {
    expect(formatCountNickname('E-Odyssey', 4)).toBe('E-Odyssey (4)');
  });

  it('affiche le nom seul quand N = 0', () => {
    expect(formatCountNickname('E-Odyssey', 0)).toBe('E-Odyssey');
  });

  it('respecte la limite Discord de 32 caractères', () => {
    const long = 'A'.repeat(32);
    const result = formatCountNickname(long, 12);
    expect(result.length).toBeLessThanOrEqual(32);
    expect(result.endsWith(' (12)')).toBe(true);
  });
});

describe('targetNickname', () => {
  it('drops the count in discreet mode', () => {
    expect(targetNickname('E-Odyssey', 4, true)).toBe('E-Odyssey');
    expect(targetNickname('E-Odyssey', 0, true)).toBe('E-Odyssey');
  });
  it('caps the plain name at 32 characters in discreet mode', () => {
    expect(targetNickname('x'.repeat(40), 4, true)).toBe('x'.repeat(32));
  });
  it('matches formatCountNickname otherwise', () => {
    expect(targetNickname('E-Odyssey', 4, false)).toBe(formatCountNickname('E-Odyssey', 4));
    expect(targetNickname('E-Odyssey', 0, false)).toBe('E-Odyssey');
  });
});

describe('musicBotIdentityFor', () => {
  const entry = (serverConfigId: number, ts3ClientId: number, status: string, nickname?: string): BotEntry => ({
    bot: { currentConfig: { serverConfigId, nickname }, ts3ClientId, status },
  });

  it('keeps only bots of the given server', () => {
    const id = musicBotIdentityFor([entry(1, 11, 'playing'), entry(2, 22, 'playing')], 1);
    expect([...id.clids]).toEqual(['11']);
  });

  it('skips clid 0 and nicknames of stopped/error bots', () => {
    const stopped = musicBotIdentityFor([entry(1, 0, 'stopped', 'DJ')], 1);
    expect(stopped.clids.size).toBe(0);
    expect(stopped.nicknames.size).toBe(0);
    const errored = musicBotIdentityFor([entry(1, 0, 'error', 'DJ')], 1);
    expect(errored.nicknames.size).toBe(0);
    const playing = musicBotIdentityFor([entry(1, 0, 'playing', 'DJ')], 1);
    expect(playing.clids.size).toBe(0);
    expect([...playing.nicknames]).toEqual(['DJ']);
  });

  it('with null configId returns empty sets', () => {
    const id = musicBotIdentityFor([entry(1, 11, 'playing', 'DJ')], null);
    expect(id.clids.size).toBe(0);
    expect(id.nicknames.size).toBe(0);
  });
});

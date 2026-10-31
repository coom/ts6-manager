import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanTrackTitle, chunkLyrics, lyricsInputFromTrack } from './lyrics.js';

describe('cleanTrackTitle', () => {
  it('strips bracketed YouTube noise', () => {
    expect(cleanTrackTitle('Bohemian Rhapsody (Official Video)')).toBe('Bohemian Rhapsody');
    expect(cleanTrackTitle('Alors on danse [Clip Officiel]')).toBe('Alors on danse');
    expect(cleanTrackTitle('Take on Me (Official 4K Video)')).toBe('Take on Me');
    expect(cleanTrackTitle('Numb (Official Music Video) [HD]')).toBe('Numb');
    expect(cleanTrackTitle('Shape of You (Lyrics)')).toBe('Shape of You');
  });

  it('keeps meaningful parentheses', () => {
    expect(cleanTrackTitle('Time (You and I)')).toBe('Time (You and I)');
  });

  it('collapses leftover whitespace', () => {
    expect(cleanTrackTitle('  Song   (Official Audio)  ')).toBe('Song');
  });

  it('returns plain titles untouched', () => {
    expect(cleanTrackTitle('Bohemian Rhapsody')).toBe('Bohemian Rhapsody');
  });
});

describe('chunkLyrics', () => {
  it('returns a single chunk when everything fits', () => {
    expect(chunkLyrics('HEAD', 'line1\nline2', 100)).toEqual(['HEAD\nline1\nline2']);
  });

  it('splits on line boundaries, never mid-line', () => {
    const chunks = chunkLyrics('', 'aaaa\nbbbb\ncccc', 9);
    expect(chunks).toEqual(['aaaa\nbbbb', 'cccc']);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(9);
  });

  it('puts the header in the first chunk only', () => {
    const chunks = chunkLyrics('🎤 Artist — Title', 'l1\nl2\nl3\nl4', 20);
    expect(chunks[0].startsWith('🎤 Artist — Title')).toBe(true);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[1]).not.toContain('🎤');
  });

  it('hard-splits a single line longer than maxLen (degenerate case)', () => {
    const chunks = chunkLyrics('', 'x'.repeat(25), 10);
    expect(chunks).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  });

  it('drops empty/whitespace-only chunks', () => {
    expect(chunkLyrics('', '\n\n\n', 50)).toEqual([]);
  });

  it('works with an empty header (Discord mode)', () => {
    expect(chunkLyrics('', 'hello', 50)).toEqual(['hello']);
  });
});

import { fetchLyrics, suggestCandidates } from './lyrics.js';

describe('lyricsInputFromTrack', () => {
  it('keeps a real artist in both input and label', () => {
    const { input, label } = lyricsInputFromTrack({ artist: 'Queen', title: 'Bohemian Rhapsody' });
    expect(input).toEqual({ artist: 'Queen', title: 'Bohemian Rhapsody' });
    expect(label).toBe('Queen — Bohemian Rhapsody');
  });

  it('treats the "Unknown" sentinel as an absent artist', () => {
    const { input, label } = lyricsInputFromTrack({ artist: 'Unknown', title: 'Some Song' });
    expect(input.artist).toBeUndefined();
    expect(label).toBe('Some Song');
  });

  it('treats the "Unknown Artist" sentinel (Spotify metadata) as an absent artist', () => {
    const { input, label } = lyricsInputFromTrack({ artist: 'Unknown Artist', title: 'Some Song' });
    expect(input.artist).toBeUndefined();
    expect(label).toBe('Some Song');
  });

  it('cleans the title for search but keeps the raw title in the label', () => {
    const { input, label } = lyricsInputFromTrack({ artist: 'Artist', title: 'Song (Official Video)' });
    expect(input.title).toBe('Song');
    expect(label).toBe('Artist — Song (Official Video)');
  });

  it('handles a missing artist property', () => {
    const { input, label } = lyricsInputFromTrack({ title: 'Some Song' });
    expect(input.artist).toBeUndefined();
    expect(label).toBe('Some Song');
  });
});

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('fetchLyrics', () => {
  const fetchMock = vi.fn();

  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock.mockReset();
    // Unscripted calls (e.g. the suggest fallback) answer 404 = not found.
    fetchMock.mockResolvedValue(jsonResponse({}, 404));
    vi.stubGlobal('fetch', fetchMock);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    warnSpy.mockRestore();
  });

  it('returns the LRCLIB exact match first', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      artistName: 'Queen', trackName: 'Bohemian Rhapsody',
      plainLyrics: 'Is this the real life?', instrumental: false,
    }));
    const r = await fetchLyrics({ artist: 'Queen', title: 'Bohemian Rhapsody' });
    expect(r).toMatchObject({ artist: 'Queen', lyrics: 'Is this the real life?', source: 'lrclib' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('lrclib.net/api/get?');
  });

  it('falls back to LRCLIB search when exact match 404s', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: 'not found' }, 404))
      .mockResolvedValueOnce(jsonResponse([
        { artistName: 'A', trackName: 'T', plainLyrics: '', instrumental: false },
        { artistName: 'Queen', trackName: 'Bohemian Rhapsody', plainLyrics: 'lyrics here', instrumental: false },
      ]));
    const r = await fetchLyrics({ artist: 'Queen', title: 'Bohemian Rhapsody' });
    expect(r).toMatchObject({ lyrics: 'lyrics here', source: 'lrclib' });
    expect(String(fetchMock.mock.calls[1][0])).toContain('lrclib.net/api/search?');
  });

  it('skips the exact-match step for free-text queries', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([
      { artistName: 'Queen', trackName: 'Bohemian Rhapsody', plainLyrics: 'found', instrumental: false },
    ]));
    const r = await fetchLyrics({ query: 'queen bohemian rhapsody' });
    expect(r?.lyrics).toBe('found');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/search?');
  });

  it('falls back to lyrics.ovh when LRCLIB has nothing', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 404))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ lyrics: 'ovh lyrics' }));
    const r = await fetchLyrics({ artist: 'Queen', title: 'Bohemian Rhapsody' });
    expect(r).toMatchObject({ lyrics: 'ovh lyrics', source: 'lyrics.ovh' });
    expect(String(fetchMock.mock.calls[2][0])).toContain('api.lyrics.ovh/v1/');
  });

  it('returns null when every source fails or is empty', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(jsonResponse({ error: 'No lyrics found' }, 404));
    const r = await fetchLyrics({ artist: 'Nobody', title: 'Nothing' });
    expect(r).toBeNull();
  });

  it('reports LRCLIB instrumentals explicitly', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      artistName: 'Vangelis', trackName: 'Chariots of Fire',
      plainLyrics: null, instrumental: true,
    }));
    const r = await fetchLyrics({ artist: 'Vangelis', title: 'Chariots of Fire' });
    expect(r).toMatchObject({ instrumental: true, lyrics: '' });
  });

  it('never calls lyrics.ovh v1 directly without both artist and title', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    const r = await fetchLyrics({ query: 'unknown song' });
    expect(r).toBeNull();
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toHaveLength(2); // LRCLIB search + one suggest (no title)
    expect(urls[1]).toContain('api.lyrics.ovh/suggest/unknown%20song');
    expect(urls.some((u) => u.includes('/v1/'))).toBe(false);
  });
});

describe('suggestCandidates', () => {
  const entry = (artist: string, title: string, title_short?: string) => ({
    title, title_short, artist: { name: artist }, type: 'track',
  });

  it('prefers title_short over title', () => {
    expect(suggestCandidates({ data: [entry('Stromae', 'Alors on danse (Radio Edit)', 'Alors on danse')] }))
      .toEqual([{ artist: 'Stromae', title: 'Alors on danse' }]);
  });

  it('falls back to title when title_short is missing or empty', () => {
    expect(suggestCandidates({ data: [entry('A', 'T1'), entry('B', 'T2', '')] }))
      .toEqual([{ artist: 'A', title: 'T1' }, { artist: 'B', title: 'T2' }]);
  });

  it('ignores entries without artist or title', () => {
    const data = [
      { title: 'No artist' },
      { title: 'Empty artist', artist: { name: '' } },
      { artist: { name: 'No title' } },
      { title: '', artist: { name: 'Empty title' } },
      null,
      entry('Ok', 'Fine'),
    ];
    expect(suggestCandidates({ data })).toEqual([{ artist: 'Ok', title: 'Fine' }]);
  });

  it('removes case-insensitive duplicates', () => {
    expect(suggestCandidates({ data: [entry('Queen', 'Bohemian Rhapsody'), entry('QUEEN', 'bohemian rhapsody'), entry('Queen', 'Other')] }))
      .toEqual([{ artist: 'Queen', title: 'Bohemian Rhapsody' }, { artist: 'Queen', title: 'Other' }]);
  });

  it('removes the excluded pair (case-insensitive)', () => {
    expect(suggestCandidates(
      { data: [entry('Queen', 'Bohemian Rhapsody'), entry('Queen', 'Other')] },
      { artist: 'queen', title: 'BOHEMIAN RHAPSODY' },
    )).toEqual([{ artist: 'Queen', title: 'Other' }]);
  });

  it('honours the max limit (default 3)', () => {
    const data = [1, 2, 3, 4, 5].map((i) => entry(`A${i}`, `T${i}`));
    expect(suggestCandidates({ data })).toHaveLength(3);
    expect(suggestCandidates({ data }, undefined, 2)).toHaveLength(2);
  });

  it('returns [] on malformed input', () => {
    expect(suggestCandidates(null)).toEqual([]);
    expect(suggestCandidates({})).toEqual([]);
    expect(suggestCandidates({ data: 'nope' })).toEqual([]);
    expect(suggestCandidates('x')).toEqual([]);
  });
});

describe('fetchLyrics with LRCLIB down (lyrics.ovh suggest fallback)', () => {
  const fetchMock = vi.fn();
  let warnSpy: ReturnType<typeof vi.spyOn>;

  const suggestBody = (...pairs: Array<[string, string, string?]>) => ({
    data: pairs.map(([artist, title, title_short]) => ({ title, title_short, artist: { name: artist }, type: 'track' })),
    total: pairs.length,
  });

  /** Routes by URL: LRCLIB 502, scripted suggest/v1 answers, else 404. */
  function route(opts: {
    suggest?: Record<string, unknown>;
    v1?: Record<string, string>;
  }) {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = new URL(String(input));
      if (url.host === 'lrclib.net') return jsonResponse({}, 502);
      if (url.pathname.startsWith('/suggest/')) {
        const term = decodeURIComponent(url.pathname.slice('/suggest/'.length));
        return jsonResponse(opts.suggest?.[term] ?? { data: [], total: 0 });
      }
      if (url.pathname.startsWith('/v1/')) {
        const key = url.pathname.slice('/v1/'.length).split('/').map(decodeURIComponent).join('|');
        const lyrics = opts.v1?.[key];
        return lyrics ? jsonResponse({ lyrics }) : jsonResponse({ error: 'No lyrics found' }, 404);
      }
      return jsonResponse({}, 404);
    });
  }

  const allCalls = () => fetchMock.mock.calls.map((c) => new URL(String(c[0])));
  const v1Calls = () => allCalls().filter((u) => u.pathname.startsWith('/v1/'));
  const suggestCalls = () => allCalls().filter((u) => u.pathname.startsWith('/suggest/'));

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    warnSpy.mockRestore();
  });

  it('resolves a free-text query through suggest then v1', async () => {
    route({
      suggest: { 'queen bohemian rhapsody': suggestBody(['Queen', 'Bohemian Rhapsody (Remastered)', 'Bohemian Rhapsody']) },
      v1: { 'Queen|Bohemian Rhapsody': '  Is this the real life?  ' },
    });
    const r = await fetchLyrics({ query: 'queen bohemian rhapsody' });
    expect(r).toEqual({
      artist: 'Queen', title: 'Bohemian Rhapsody', lyrics: 'Is this the real life?',
      source: 'lyrics.ovh', instrumental: false,
    });
  });

  it('handles a YouTube-style track: channel as artist, "Artist - Title" as title', async () => {
    route({
      suggest: { 'Queen - Bohemian Rhapsody': suggestBody(['Queen', 'Bohemian Rhapsody']) },
      v1: { 'Queen|Bohemian Rhapsody': 'real life' },
    });
    const r = await fetchLyrics({ artist: 'QueenVEVO', title: 'Queen - Bohemian Rhapsody' });
    expect(r).toMatchObject({ artist: 'Queen', title: 'Bohemian Rhapsody', lyrics: 'real life', source: 'lyrics.ovh' });
    const terms = suggestCalls().map((u) => decodeURIComponent(u.pathname.slice('/suggest/'.length)));
    expect(terms).toEqual(['QueenVEVO Queen - Bohemian Rhapsody', 'Queen - Bohemian Rhapsody']);
    expect(v1Calls()).toHaveLength(2); // exact (step 3) + the candidate
  });

  it('does not run the second suggest when the first returns candidates', async () => {
    route({
      suggest: { 'a b': suggestBody(['X', 'Y']) },
      v1: { 'X|Y': 'words' },
    });
    await fetchLyrics({ artist: 'a', title: 'b' });
    expect(suggestCalls()).toHaveLength(1);
  });

  it('picks the second candidate when the first has no lyrics', async () => {
    route({
      suggest: { q: suggestBody(['A1', 'T1'], ['A2', 'T2']) },
      v1: { 'A2|T2': 'second wins' },
    });
    const r = await fetchLyrics({ query: 'q' });
    expect(r).toMatchObject({ artist: 'A2', title: 'T2', lyrics: 'second wins' });
  });

  it('never tries more than 3 candidates', async () => {
    route({
      suggest: { q: suggestBody(['A1', 'T1'], ['A2', 'T2'], ['A3', 'T3'], ['A4', 'T4'], ['A5', 'T5']) },
      v1: { 'A4|T4': 'too far' },
    });
    const r = await fetchLyrics({ query: 'q' });
    expect(r).toBeNull();
    expect(v1Calls()).toHaveLength(3);
  });

  it('skips the pair already tried at step 3', async () => {
    route({
      suggest: { 'a b': suggestBody(['a', 'b'], ['C', 'D']) },
      v1: { 'C|D': 'other' },
    });
    const r = await fetchLyrics({ artist: 'a', title: 'b' });
    expect(r).toMatchObject({ artist: 'C', title: 'D' });
    expect(v1Calls().map((u) => u.pathname)).toEqual(['/v1/a/b', '/v1/C/D']);
  });

  it('returns null when everything fails', async () => {
    route({});
    expect(await fetchLyrics({ artist: 'Nobody', title: 'Nothing' })).toBeNull();
    expect(await fetchLyrics({ query: 'nothing at all' })).toBeNull();
  });
});

describe('getJson logging', () => {
  const fetchMock = vi.fn();
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    warnSpy.mockRestore();
  });

  const warned = () => warnSpy.mock.calls.map((c) => c.join(' '));

  it('logs an unexpected HTTP status with host+pathname and no query string', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 502));
    await fetchLyrics({ query: 'secret words' });
    const lines = warned();
    expect(lines).toContain('[Lyrics] lrclib.net/api/search → HTTP 502');
    // LRCLIB carries the search in the query string: it must never be logged.
    expect(lines.filter((l) => l.includes('lrclib.net')).some((l) => l.includes('secret') || l.includes('?'))).toBe(false);
  });

  it('does not log a 404', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'No lyrics found' }, 404));
    await fetchLyrics({ artist: 'A', title: 'B' });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('logs network errors with the error message', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    await fetchLyrics({ query: 'x' });
    expect(warned()).toContain('[Lyrics] lrclib.net/api/search → network down');
  });

  it('logs timeouts', async () => {
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    fetchMock.mockRejectedValue(err);
    await fetchLyrics({ query: 'x' });
    expect(warned()).toContain('[Lyrics] lrclib.net/api/search → timeout');
  });
});

describe('fetchLyrics robustness', () => {
  const fetchMock = vi.fn();
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse({}, 404));
    vi.stubGlobal('fetch', fetchMock);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    warnSpy.mockRestore();
  });

  const warned = () => warnSpy.mock.calls.map((c) => c.join(' '));
  const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

  it('sends no request after the overall deadline and warns once', async () => {
    const deadline = new AbortController();
    // The budget runs out during the first call, which answers 502.
    fetchMock.mockImplementation(async () => {
      deadline.abort();
      return jsonResponse({}, 502);
    });
    const r = await fetchLyrics({ artist: 'Queen', title: 'Bohemian Rhapsody' }, deadline.signal);
    expect(r).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warned().filter((l) => l.includes('gave up'))).toHaveLength(1);
    expect(warned().filter((l) => l.includes('timeout'))).toHaveLength(0);
  });

  it('propagates the deadline to fetch so an in-flight call is cut', async () => {
    const deadline = new AbortController();
    fetchMock.mockImplementation((_url: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      setTimeout(() => deadline.abort(), 0); // the budget runs out during the call
    }));
    const r = await fetchLyrics({ query: 'q' }, deadline.signal);
    expect(r).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warned().filter((l) => l.includes('gave up'))).toHaveLength(1);
  });

  it('warns "gave up" when the budget runs out during the LAST call', async () => {
    const deadline = new AbortController();
    fetchMock.mockImplementation(async (input: unknown) => {
      const u = new URL(String(input));
      if (u.host === 'lrclib.net') return jsonResponse({}, 502);
      if (u.pathname.startsWith('/suggest/')) {
        return jsonResponse({ data: [{ title: 'T', artist: { name: 'A' } }] });
      }
      deadline.abort();
      return jsonResponse({}, 404);
    });
    expect(await fetchLyrics({ query: 'q' }, deadline.signal)).toBeNull();
    expect(warned().filter((l) => l.includes('gave up'))).toHaveLength(1);
  });

  it('does not log a timeout line when the deadline is what cut the call', async () => {
    const deadline = new AbortController();
    fetchMock.mockImplementation(async () => {
      deadline.abort();
      const err = new Error('timed out');
      err.name = 'TimeoutError';
      throw err;
    });
    expect(await fetchLyrics({ query: 'q' }, deadline.signal)).toBeNull();
    expect(warned().filter((l) => l.includes('→ timeout'))).toHaveLength(0);
    expect(warned().filter((l) => l.includes('gave up'))).toHaveLength(1);
  });

  it('does not even start when the deadline has already passed', async () => {
    const deadline = new AbortController();
    deadline.abort();
    expect(await fetchLyrics({ query: 'x' }, deadline.signal)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warned().filter((l) => l.includes('gave up'))).toHaveLength(1);
  });

  it('stops inside the candidate loop once the deadline passes', async () => {
    const deadline = new AbortController();
    fetchMock.mockImplementation(async (input: unknown) => {
      const u = new URL(String(input));
      if (u.host === 'lrclib.net') return jsonResponse({}, 404);
      if (u.pathname.startsWith('/suggest/')) {
        return jsonResponse({ data: [1, 2, 3].map((i) => ({ title: `T${i}`, artist: { name: `A${i}` } })) });
      }
      deadline.abort(); // first v1 candidate burns the budget
      return jsonResponse({}, 404);
    });
    expect(await fetchLyrics({ query: 'q' }, deadline.signal)).toBeNull();
    expect(urls().filter((u) => u.includes('/v1/'))).toHaveLength(1);
    expect(warned().filter((l) => l.includes('gave up'))).toHaveLength(1);
  });

  it('never sends "." or ".." as a lyrics.ovh path segment', async () => {
    expect(await fetchLyrics({ artist: '..', title: 'Song' })).toBeNull();
    expect(await fetchLyrics({ artist: 'Artist', title: ' . ' })).toBeNull();
    expect(urls().filter((u) => u.includes('api.lyrics.ovh/v1/'))).toHaveLength(0);
  });

  it('never sends "." or ".." as a suggest term', async () => {
    expect(await fetchLyrics({ query: '..' })).toBeNull();
    expect(await fetchLyrics({ query: '.' })).toBeNull();
    expect(urls().filter((u) => u.includes('/suggest/'))).toHaveLength(0);
  });

  it('skips candidates whose artist or title is a dot segment', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const u = new URL(String(input));
      if (u.host === 'lrclib.net') return jsonResponse({}, 404);
      if (u.pathname.startsWith('/suggest/')) {
        return jsonResponse({ data: [{ title: 'Song', artist: { name: '..' } }] });
      }
      return jsonResponse({ lyrics: 'should not be reached' });
    });
    expect(await fetchLyrics({ query: 'q' })).toBeNull();
    expect(urls().filter((u) => u.includes('/v1/'))).toHaveLength(0);
  });

  it('logs the network error cause code', async () => {
    const err = new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    fetchMock.mockRejectedValue(err);
    await fetchLyrics({ query: 'x' });
    expect(warned()).toContain('[Lyrics] lrclib.net/api/search → fetch failed (ENOTFOUND)');
  });

  it('logs "invalid JSON" instead of the parser message', async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200,
      json: async () => { throw new SyntaxError('Unexpected token < in <html>secret body'); },
    } as unknown as Response);
    expect(await fetchLyrics({ query: 'x' })).toBeNull();
    const lines = warned();
    expect(lines).toContain('[Lyrics] lrclib.net/api/search → invalid JSON');
    expect(lines.some((l) => l.includes('secret body'))).toBe(false);
  });

  it('stops at the first term that has candidates, even if none has lyrics', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const u = new URL(String(input));
      if (u.host === 'lrclib.net') return jsonResponse({}, 404);
      if (u.pathname.startsWith('/suggest/')) {
        return jsonResponse({ data: [{ title: 'T', artist: { name: 'A' } }] });
      }
      return jsonResponse({ error: 'No lyrics found' }, 404);
    });
    expect(await fetchLyrics({ artist: 'Chan', title: 'Some Title' })).toBeNull();
    expect(urls().filter((u) => u.includes('/suggest/'))).toHaveLength(1);
  });

  it('sends a single suggest call when query and title are identical', async () => {
    await fetchLyrics({ title: 'x' });
    expect(urls().filter((u) => u.includes('/suggest/'))).toHaveLength(1);
  });
});

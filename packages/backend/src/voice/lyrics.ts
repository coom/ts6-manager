/**
 * Lyrics lookup shared by the TS (!lyrics) and Discord (/lyrics) commands.
 * Sources: LRCLIB (no API key), then lyrics.ovh as a 2-step fallback (exact
 * artist/title, then a Deezer-backed fuzzy search) so an LRCLIB outage does
 * not break lookups. Pure helpers (title cleaning, chunking) live here too
 * so both bridges stay thin.
 */

const FETCH_TIMEOUT_MS = 10_000;
/** Overall budget for one fetchLyrics call, whatever the number of steps. */
const TOTAL_TIMEOUT_MS = 30_000;
const USER_AGENT = 'ts6-manager';

export interface LyricsResult {
  artist: string;
  title: string;
  lyrics: string;
  source: 'lrclib' | 'lyrics.ovh';
  instrumental: boolean;
}

export interface LyricsQuery {
  artist?: string;
  title?: string;
  query?: string;
}

/**
 * Strips the noise YouTube appends to track titles — "(Official Video)",
 * "[Clip Officiel]", "(Lyrics)", "HD", "4K", … — so the title can be used
 * as a lyrics search term. Parentheses that are part of the actual title
 * (no noise keyword inside) are preserved.
 */
export function cleanTrackTitle(title: string): string {
  const NOISE = /(official|officiel|video|vidéo|clip|lyric|paroles|audio|visuali[sz]er|remaster|\b(hd|4k|mv)\b)/i;
  return title
    .replace(/[([{][^()[\]{}]*[)\]}]/g, (m) => (NOISE.test(m) ? ' ' : m))
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Splits `header + lyrics` into chunks of at most `maxLen` characters,
 * cutting only on line boundaries (a single line longer than maxLen is
 * hard-split as a degenerate case). Empty chunks are dropped.
 */
export function chunkLyrics(header: string, lyrics: string, maxLen: number): string[] {
  const text = header ? `${header}\n${lyrics}` : lyrics;
  const chunks: string[] = [];
  let buf: string | null = null;
  for (let line of text.split('\n')) {
    while (line.length > maxLen) {
      if (buf !== null) { chunks.push(buf); buf = null; }
      chunks.push(line.slice(0, maxLen));
      line = line.slice(maxLen);
    }
    if (buf === null) buf = line;
    else if (buf.length + 1 + line.length <= maxLen) buf += '\n' + line;
    else { chunks.push(buf); buf = line; }
  }
  if (buf !== null) chunks.push(buf);
  return chunks.map((c) => c.trim() === '' ? '' : c).filter((c) => c !== '');
}

/** Artist placeholders emitted by the downloaders when metadata is missing. */
const UNKNOWN_ARTIST_SENTINELS = new Set(['Unknown', 'Unknown Artist']);

/**
 * Builds the fetchLyrics input and the user-facing label for a now-playing
 * track: placeholder artists are treated as absent and the title is cleaned
 * for search while the label keeps the original title.
 */
export function lyricsInputFromTrack(np: { artist?: string; title: string }): { input: LyricsQuery; label: string } {
  const artist = np.artist && !UNKNOWN_ARTIST_SENTINELS.has(np.artist) ? np.artist : undefined;
  return {
    input: { artist, title: cleanTrackTitle(np.title) },
    label: `${artist ? `${artist} — ` : ''}${np.title}`,
  };
}

/** host + pathname only: the query string may carry what the user searched for. */
function logLabel(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return 'invalid-url';
  }
}

/** Thrown by getJson once the overall deadline has passed; caught in fetchLyrics. */
class DeadlineExceeded extends Error {}

/** `.` and `..` survive encodeURIComponent and would be normalised out of the URL path. */
const DOT_SEGMENT = /^\.{1,2}$/;

/**
 * GET a JSON endpoint; null on any error, non-2xx or timeout. A 404 is the
 * normal "no lyrics" answer and stays silent; other failures are logged.
 * Throws DeadlineExceeded (no request sent) once `deadline` has aborted.
 */
async function getJson(url: string, deadline: AbortSignal): Promise<unknown | null> {
  if (deadline.aborted) throw new DeadlineExceeded();
  const perCall = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  // AbortSignal.any needs Node >= 20.3 (engines allows 20.0); the pre-call deadline check covers the fallback.
  const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([perCall, deadline]) : perCall;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal,
    });
    if (!res.ok) {
      if (res.status !== 404) console.warn(`[Lyrics] ${logLabel(url)} → HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (err: any) {
    // The overall deadline is reported once by fetchLyrics, not per call.
    if (deadline.aborted) return null;
    let reason: string;
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      reason = 'timeout';
    } else if (err instanceof SyntaxError) {
      reason = 'invalid JSON'; // the message quotes part of the body
    } else {
      reason = err?.message ?? String(err);
      const cause = err?.cause;
      const detail = cause?.code ?? cause?.message;
      if (detail) reason += ` (${detail})`;
    }
    console.warn(`[Lyrics] ${logLabel(url)} → ${reason}`);
    return null;
  }
}

/** lyrics.ovh v1 lookup for an exact artist/title; null if no lyrics. */
async function fetchOvhLyrics(artist: string, title: string, deadline: AbortSignal): Promise<LyricsResult | null> {
  if (DOT_SEGMENT.test(artist.trim()) || DOT_SEGMENT.test(title.trim())) return null;
  const data = await getJson(
    `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
    deadline,
  ) as { lyrics?: unknown } | null;
  const lyrics = typeof data?.lyrics === 'string' ? data.lyrics.trim() : '';
  return lyrics ? { artist, title, lyrics, source: 'lyrics.ovh', instrumental: false } : null;
}

/**
 * Extracts usable { artist, title } candidates from a lyrics.ovh `suggest`
 * response (Deezer search). Prefers `title_short` (no "(Radio Edit)" suffix),
 * drops entries without artist or title, de-duplicates case-insensitively,
 * excludes an already-tried pair and keeps at most `max` entries.
 */
export function suggestCandidates(
  data: unknown,
  exclude?: { artist: string; title: string },
  max = 3,
): Array<{ artist: string; title: string }> {
  const list = (data as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) return [];
  const key = (a: string, t: string) => `${a}|${t}`.toLowerCase();
  const seen = new Set<string>();
  if (exclude) seen.add(key(exclude.artist, exclude.title));
  const out: Array<{ artist: string; title: string }> = [];
  for (const e of list) {
    if (out.length >= max) break;
    const artist = typeof e?.artist?.name === 'string' ? e.artist.name.trim() : '';
    const short = typeof e?.title_short === 'string' ? e.title_short.trim() : '';
    const full = typeof e?.title === 'string' ? e.title.trim() : '';
    const title = short || full;
    if (!artist || !title) continue;
    const k = key(artist, title);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ artist, title });
  }
  return out;
}

/** Maps an LRCLIB record to a LyricsResult; null if it has no usable lyrics. */
function toLrclibResult(entry: any): LyricsResult | null {
  if (!entry || typeof entry !== 'object') return null;
  const artist = String(entry.artistName ?? '');
  const title = String(entry.trackName ?? '');
  if (entry.instrumental === true) {
    return { artist, title, lyrics: '', source: 'lrclib', instrumental: true };
  }
  const lyrics = typeof entry.plainLyrics === 'string' ? entry.plainLyrics.trim() : '';
  if (!lyrics) return null;
  return { artist, title, lyrics, source: 'lrclib', instrumental: false };
}

/**
 * Fetches lyrics for a track. Cascade: 1) LRCLIB exact match (when artist and
 * title are known) → 2) LRCLIB fuzzy search → 3) lyrics.ovh exact (artist+title
 * only) → 4) lyrics.ovh suggest search (query, then title alone) and the first
 * 3 candidates fetched via v1. Every step swallows its own errors (unexpected
 * statuses, timeouts and network errors are logged); null means "not found".
 * The whole cascade shares a 30 s budget: once spent, no further request
 * is sent and a single "gave up" line is logged.
 */
export async function fetchLyrics(
  input: LyricsQuery,
  deadline: AbortSignal = AbortSignal.timeout(TOTAL_TIMEOUT_MS), // injectable for tests
): Promise<LyricsResult | null> {
  try {
    const r = await runCascade(input, deadline);
    if (!r && deadline.aborted) throw new DeadlineExceeded(); // budget spent during the last call
    return r;
  } catch (err) {
    if (err instanceof DeadlineExceeded) {
      console.warn(`[Lyrics] gave up after ${TOTAL_TIMEOUT_MS / 1000}s`);
      return null;
    }
    throw err;
  }
}

async function runCascade(input: LyricsQuery, deadline: AbortSignal): Promise<LyricsResult | null> {
  const artist = input.artist?.trim() ?? '';
  const title = input.title?.trim() ?? '';
  const query = input.query?.trim() || [artist, title].filter(Boolean).join(' ');

  // 1. LRCLIB exact match
  if (artist && title) {
    const data = await getJson(
      `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`,
      deadline,
    );
    const r = toLrclibResult(data);
    if (r) return r;
  }

  // 2. LRCLIB fuzzy search — first entry with usable lyrics wins
  if (query) {
    const data = await getJson(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, deadline);
    if (Array.isArray(data)) {
      for (const entry of data) {
        const r = toLrclibResult(entry);
        if (r) return r;
      }
    }
  }

  // 3. lyrics.ovh fallback
  if (artist && title) {
    const r = await fetchOvhLyrics(artist, title, deadline);
    if (r) return r;
  }

  // 4. lyrics.ovh fuzzy search (Deezer-backed suggest): query, then title alone
  const terms = [...new Set([query, title].filter(Boolean))];
  for (const term of terms) {
    if (DOT_SEGMENT.test(term)) continue;
    const data = await getJson(`https://api.lyrics.ovh/suggest/${encodeURIComponent(term)}`, deadline);
    const candidates = suggestCandidates(data, artist && title ? { artist, title } : undefined);
    if (candidates.length === 0) continue;
    for (const c of candidates) {
      const r = await fetchOvhLyrics(c.artist, c.title, deadline);
      if (r) return r;
    }
    break;
  }

  return null;
}

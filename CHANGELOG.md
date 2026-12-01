# Changelog

Notable changes to TS6 Manager. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Started at the 2026-08-06 security review; earlier history is in the git log.

## [Unreleased]

### Security

Full security review of the codebase. Twelve issues, three of them high severity.

- **MFA bypass via JWT token-class confusion** (high). Access, MFA-challenge and
  forced-password-change tokens were all HS256 over the same secret with no
  discriminator any verifier read. The challenge token issued after the password
  step alone was therefore accepted as a full session, so knowing a password was
  enough to reach admin without the second factor. Tokens now carry a `typ`
  claim, asserted in `authMiddleware`, both short-lived token verifiers and the
  WebSocket handshake; `req.user` is built field by field instead of spreading
  the payload. Regression cover in `middleware/auth.test.ts`.
- **Bot-flow secrets readable by any account** (high). `GET /api/bots` and
  `GET /api/bots/:id` had no role guard while the writes did, exposing webhook
  secrets — the only control on the unauthenticated webhook endpoint — plus
  HTTP-action `Authorization` headers and channel passwords. Router is admin-only.
- **yt-dlp argument injection** (high). A URL beginning with `-` was parsed as an
  option; `--config-location` loads a config file that can carry `--exec`,
  giving command execution on the host. Every call site now rejects such URLs and
  places a literal `--` before the positional.
- **WebSocket had no authorization.** It accepted any signed token, never
  re-checked whether the account was still enabled, and broadcast every server's
  events to every socket. It now verifies the token class, confirms the account,
  and scopes each event by `serverConfigId`.
- **SSH host key was never verified.** Without a `hostVerifier`, ssh2 accepts any
  host key, handing the ServerQuery password to a machine-in-the-middle. The
  SHA-256 fingerprint is pinned on first connect and a change is refused.
- **Unguarded reads that crossed a privilege boundary.** `privilegekeylist`
  (redeemable as TeamSpeak Server Admin), the widget list (tokens for every
  server), and `clientdblist` / `clientdbinfo` / `banlist` / `logview` (the
  client IPs the existing control on `clientlist` deliberately withholds) are
  now admin-only.
- **SSRF from music commands.** `!play` / `!queue` / `!stream` reach yt-dlp and
  the sidecar's ffmpeg and are open to any TeamSpeak or Discord user when no
  command server-group is configured. URLs are now checked with `validateUrl`,
  matching the radio path.
- **MFA recovery codes had 32 bits of entropy** for a credential that replaces
  the second factor outright. Raised to 64 bits; comparison is constant-time.
- **Media sidecar.** Accepted local filesystem paths as an ffmpeg input, letting
  a caller relay host files to stream viewers, and served unauthenticated
  requests when `SIDECAR_TOKEN` was unset. Restricted to `http(s)` and fails
  closed; the backend mints a random token per spawn, so local mode needs no
  configuration.
- **Dependency advisories published after the review.** `pnpm audit` had gone
  from clean to one critical and 27 high. axios moves to 1.20 (outbound-request
  advisories, among them `maxRedirects: 0` not enforced by the fetch adapter;
  the backend uses the Node adapter, so the SSRF guard held). Also bumped:
  express, `@xmldom/xmldom` (SAML parsing), undici, proxy-addr, qs,
  body-parser, nanoid, ip-address, deepmerge-ts and the build tooling; the
  unused `pino` and `pino-pretty` are gone. The frontend moves from
  `react-router-dom` 6 to `react-router` 7.18, the last release line that
  supports React 18, for its fixes to an open redirect through a backslash in
  `<Link>` / `useNavigate` and a constructor injection in SSR error hydration
  (neither reachable here: no SSR, every navigation target is static or a
  numeric id). Navigation keeps the v6 behaviour (no React transitions).
  multer moves from 1.4.5-lts.2 to 2.4: the `-lts` suffix makes it a
  prerelease that advisory ranges never match, so the audit never reported its
  ten high-severity upload DoS advisories. The media sidecar now requires Go
  1.27.2, since 1.25 no longer gets security releases and six reachable stdlib
  advisories in `net/http` and `crypto/tls` are fixed only in 1.26.9 and
  1.27.2; `x/net` moves to 0.60 and `x/crypto` to 0.57. Two advisories are now
  ignored in `auditConfig.ignoreGhsas`, `braces` (no fix released) and
  `postcss-selector-parser`, both reached only through the Tailwind 3 build.
  The previously ignored esbuild advisory has been withdrawn and is no longer
  listed.
- **Dependency advisories published after 2026-10-17.** The scheduled CI run of
  2026-10-26 failed again on advisories published after the previous fix.
  multer moves to 2.5.0 (DoS through an asynchronous `fileFilter` still pending
  after the request is closed; not reachable here, the only `fileFilter` is
  synchronous), body-parser to 1.20.9 (DoS through extra bytes after a
  compressed body) and follow-redirects to 1.16.2 (credential headers could
  survive a cross-origin redirect when passed as an array or declared through
  `sensitiveHeaders`). vite moves to 6.4.5 (development server only:
  `launch-editor`, custom middleware and `server.fs.allow`). `zod` is removed
  from the backend and the frontend, where it was never imported, and the copy
  still pulled in by the lint toolchain (`eslint-plugin-react-hooks`) is forced
  to 4.x (4.6.7) through `pnpm.overrides`, since no 3.x release fixes its
  advisory. The media sidecar now requires Go 1.27.3 (`crypto/x509`, reachable
  through the closing of the PeerConnection) and `x/net` moves to 0.62 (with
  `x/crypto` 0.58 and `x/sys` 0.49 as its dependencies). The official golang
  image pins `GOTOOLCHAIN=local`, so a host with a cached `golang:1.27-bookworm`
  older than 1.27.3 must rebuild with `docker compose build --pull`.
- **Dependency advisories published after 2026-10-28.** The scheduled CI run
  of 2026-11-16 failed on govulncheck, and `pnpm audit` then reported `effect`.
  The media sidecar now requires Go 1.27.4 (`net/http`: an HTTP/1 server could
  crash on a race between the `Connection: close` header set by
  `MaxBytesReader` and a header written by the handler; reachable, since the
  sidecar caps every request body with `MaxBytesReader` and serves its API with
  `http.ListenAndServe`). `effect` is forced to 3.x (3.22.5) through
  `pnpm.overrides` (ReDoS in the regex compiled by
  `Schema.TemplateLiteral`; pulled in only by the Prisma CLI through
  `@prisma/config`, which pins it to 3.21.0, and not reachable from external
  input since only the local Prisma configuration is parsed; no Prisma 6.x
  release fixes it). The frontend image now starts from
  `nginx/nginx-unprivileged`, where NGINX now publishes its unprivileged
  images: the former `nginxinc/nginx-unprivileged` stopped at 1.30.6,
  which the Trivy scan in CI flags for six HIGH and CRITICAL nginx CVEs fixed
  in 1.30.7 (mail proxy, HTTP/2, HTTP/3, TLS, resolver). None of these
  features is enabled in the generated configuration (plain HTTP on port 8080,
  no `resolver`, no `mail` block). The official golang image pins
  `GOTOOLCHAIN=local`, so a host with a cached `golang:1.27-bookworm` older
  than 1.27.4 must rebuild with `docker compose build --pull`.
- **Dependency audit** (2026-12-01). `react-router` 7.18.5 (unauthenticated DoS and
  prototype pollution advisories, SSR only) and a `cross-spawn` override to 7.1.0
  or later (command injection on Windows, dev tooling only), so that
  `pnpm audit --audit-level high` passes again.

### Changed

- **Images and CI on Node 26** (Active LTS, security fixes until 2029-04-30;
  Node 22 security support ends 2027-04-30). The backend and frontend images
  build from `node:26-bookworm-slim` (pnpm is installed with npm there, as
  corepack is no longer bundled from Node 25), and CI runs on Node 26.
  `pnpm/action-setup`, `docker/setup-buildx-action` and
  `docker/build-push-action` moved to their Node 24 majors (v6, v4, v7, no input
  we use changed). `@discordjs/opus` is now 0.11, which ships a prebuilt binary
  for Node 26, and `engines.node` is `>=22`. Hosts rebuilding images get the new
  base image with `docker compose build --pull`.
- **BREAKING — `JWT_SECRET` and `ENCRYPTION_KEY` are now required in every
  environment**, minimum 32 characters. They previously fell back to a published
  default, and the guard only fired when `NODE_ENV` was exactly `production`,
  so any deployment run directly, under pm2 or under systemd shipped a known
  signing key. The backend now refuses to start without them.
- **BREAKING — `SIDECAR_TOKEN` is required when the sidecar runs as its own
  container** (`SIDECAR_URL` set). Generate one with `openssl rand -hex 32`.
  Not needed when the backend spawns the sidecar itself.
- The frontend's published host port is now `FRONTEND_PORT` (default 3000), so a
  deployment that does not use 3000 sets it in `.env` instead of editing the
  tracked `docker-compose.yml` and hitting a conflict on every pull. Remember
  `FRONTEND_URL` alongside it: it is the CORS allow-list value and must match
  the origin the browser actually uses.
- `ENCRYPTION_KEY` no longer falls back to `JWT_SECRET`. Existing values stay
  readable: `decrypt` retains its legacy-key path.

### Fixed

- **Upload: the failure toast now says why.** Every failed music upload showed
  the same generic message. A 413 now reports that the file is too large with
  the limit in MB (shared `MUSIC_UPLOAD_MAX_BYTES` constant), a 400 shows the
  reason sent by the server (refused extension, malformed request), and any
  other failure keeps the generic message.
- **Upload: malformed multipart requests answered 500.** A missing boundary, a
  truncated body or a malformed part header makes busboy raise a plain `Error`
  rather than a `MulterError`, so the client got a generic 500 for its own bad
  request. `errorHandler` now recognises busboy's exact messages and answers 400
  with the original message. Regression cover in `middleware/error-handler.test.ts`.
- **Discord: stale global slash commands.** The bridge only registers guild
  commands, so a global command left on the application by an earlier program
  (e.g. `/commands`) stayed in the menu and timed out with "The application did
  not respond". On connect the bridge now deletes the application's global
  commands (the Activities entry-point command excepted, Discord refuses it) and
  logs each one. Every connection removes **all** global commands of the
  application, since the bridge only uses guild commands: do not share the bot
  token with another program that declares its own global commands. An unknown
  command gets a private "unknown command" reply instead of no answer.
- **Lyrics lookup survives an LRCLIB outage.** LRCLIB's API answers 502 on every
  route; YouTube tracks (whose "artist" is the uploading channel) and free-text
  `/lyrics` queries had no fallback, and failures were swallowed without a log
  line. A last step now searches lyrics.ovh's Deezer-backed suggest endpoint
  (query, then title alone) and fetches the first matches; unexpected HTTP
  statuses, timeouts and network errors are logged as `[Lyrics] host/path → …`
  (404 = not found, not logged). The whole lookup is capped at 30 s (the old
  worst case) and `.` / `..` terms are skipped, since they would rewrite the URL
  path.
- Self-service MFA enrolment always returned 401. `/mfa/setup` and `/mfa/enable`
  sit on the public `/api/auth` mount, so `authMiddleware` never ran and
  `req.user` was always undefined, leaving MFA effectively impossible to turn on
  from the Account tab.
- **Refresh stampede logged users out of healthy sessions.** When the access
  token expired, every concurrent request 401'd at once and each fired its own
  `POST /auth/refresh`. Refresh tokens are single-use and rotate, so the first
  call won and the rest 401'd straight into `logout()` — ending a session that
  had just been renewed. Refreshes are now single-flight per tab and serialized
  across tabs with a Web Lock, re-reading persisted tokens under the lock so a
  rotation another tab performed is adopted rather than repeated. Reported in
  coom/ts6-manager#1.
- Only a 401/403 from `/auth/refresh` ends a session. Previously any failure did,
  so a 429 from the limiter that `/auth/refresh` shares with `/auth/login`, or a
  502 during a rolling deploy, signed users out over a token the server never
  looked at. The refresh request also has an explicit timeout — it bypasses the
  `api` instance to avoid interceptor recursion, which bypassed its timeout too,
  and axios defaults to none.
- A stale 401 from a request that predates a completed refresh now retries with
  the current token instead of spending another rotation.
- Role changes reach the navigation without a re-login, and a half-session
  holding tokens with `user: null` repairs itself. The persisted user was written
  only by `setAuth`, i.e. only on a real login, so a promoted user kept the
  viewer sidebar while every API call already returned 200. The identity is now
  re-read on layout mount, sharing the `['me']` query key Settings already uses.
  Reported in coom/ts6-manager#3.
- WebQuery boolean fields are compared numerically. The WebQuery returns every
  field as a string and `"0"` is truthy, so the clients table badged every
  connected client as away, permanently, and every message rendered as read.
  Reported in coom/ts6-manager#2.
- Rejected uploads answered 500 "Internal server error". A file over the size
  limit now gets 413 and any other multer rejection 400, with multer's message;
  an extension the music library does not accept gets 400.
- Accented upload filenames were decoded as Latin-1 (`été.mp3` became
  `Ã©tÃ©.mp3`), garbling the title and artist the music library derives from
  them. multer now decodes them as UTF-8; songs uploaded earlier keep their
  stored title.
- **Connection journal follows server config changes.** The journal read the
  list of servers once at startup, so a server added, edited or deleted in the
  UI was ignored until the backend restarted. Create, update and delete now
  start, restart or stop its journal at once.

### Added

- **Mobile push notifications (backend and WebUI).** A companion Android app,
  not in this repository yet, is required to receive them. A new
  `PresenceTracker` follows the server-wide count of real clients (music bots
  excluded, the same count as the Discord nickname) from SSH ServerQuery events
  on virtual server 1 and pushes through Firebase Cloud Messaging on every
  arrival and departure: about 2 s debounce, 10 s cooldown per server, silent
  rebaseline after an outage. The FCM HTTP v1 sender is built on `jsonwebtoken`
  and `axios`, without `firebase-admin`. New `PushDevice` and `PushSettings`
  models, routes under `/api/push` (devices, presence, test, admin settings),
  and a Settings > Mobile notifications tab where an admin pastes the Firebase service
  account JSON, stored encrypted and never returned. Push devices are revoked
  on password changes and on refresh-token reuse. Only nicknames, server name,
  server id and count go through Google, never IP or country.
- **Discord discreet mode.** A persisted setting that makes the bot keep its
  plain nickname, without the member count. It is toggled by the new `/discret`
  slash command, restricted to Manage Guild (hidden from other members, checked
  again by the bot, the role list is not applied), or by a switch in the Discord
  settings tab. The switch applies at once, without Save and without restarting
  the bridge, and the Save button no longer touches it.
- **Discord `/lyrics` visibility.** A required first option, `affichage`, picks
  who sees the lyrics: `Moi seul` (only the caller, follow-up chunks and errors
  included) or `Tout le salon` (the previous, public behaviour).
- **Discord `/commands` (alias `/commandes`).** Lists every slash command of the
  bot with its parameters (`<required>`, `[optional]`) and what it does, in a
  reply only the caller sees. Built from the same definitions the bridge
  registers, so it never drifts; same "Allowed roles for commands" gate as the
  other commands.
- **Discord `/who`.** Lists the nicknames of everyone connected to the bridge's
  TeamSpeak virtual server, alphabetically, in a reply only the caller sees. It
  follows the same "Allowed roles for commands" gate as the other commands;
  music bots and query clients are left out.
- **YouTube playlist import.** Pasting a playlist URL in the music library, or
  sending it to `!play`, now downloads its tracks and creates a bot-side
  playlist named after the YouTube playlist. `!play` starts on the first track
  that lands and queues the rest as they download; re-importing adds only what
  is new to the library but still queues everything, so `!play` on a playlist
  imported earlier plays it. A `watch?v=…&list=…` link — what YouTube shows in
  the address bar for a video opened from a playlist — stays a single-video
  play; only a `/playlist?list=…` URL imports. Track failures never abort the
  run: the web UI lists them all, the chat summary shows the first five. The
  track cap is `max_playlist_import` (default 50), changeable under
  Settings → YouTube.
- `packages/sidecar/ts6-media-sidecar[.exe]` is gitignored, so the compiled Go
  binary cannot be committed.
- CI also runs every Monday and on demand (`workflow_dispatch`), so high and
  critical advisories published between pushes fail the audit step instead of
  going unnoticed. The sidecar job runs `govulncheck`, which fails on any
  vulnerability the code reaches, including the Go standard library at the
  version `go.mod` requires.
- CI warns before a base runtime goes out of support. A new `eol` job reads the
  Node, Go and Debian versions pinned in the Dockerfiles, `go.mod` and `ci.yml`,
  fails 60 days before any of them reaches end of life and warns once one has
  left active support; for Go, which only patches its two latest releases, it
  warns as soon as a newer release ships. The Node image tag now names its
  Debian release (`-bookworm-slim`, the same image) so it is visible.
- Each Docker image is scanned with Trivy for high and critical vulnerabilities
  in its system packages that already have a fix. Trivy is installed from its
  release archive with a pinned checksum rather than through
  `aquasecurity/trivy-action`, whose tags were hijacked in March 2026. The
  images now apply the distribution's pending security updates at build
  (`apt-get upgrade`, `apk upgrade`): the first scan found seven critical and
  high Perl fixes the Debian base image did not carry yet. That layer is cached,
  so rebuild with `docker compose build --pull --no-cache` from time to time to
  pick up new updates.

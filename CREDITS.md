# Credits

This fork builds on the original [clusterzx/ts6-manager](https://github.com/clusterzx/ts6-manager) project (MIT).

> When a change directly adapts an external patch, finding or implementation, the same PR should update this file so attribution lands with the code that depends on it.

## Upstream project

- **Author / maintainer:** [@clusterzx](https://github.com/clusterzx) and contributors to `clusterzx/ts6-manager`
- **License:** MIT (see [LICENSE](LICENSE))

## Other forks

| Fork | Author | What we took |
|------|--------|--------------|
| [uniskela/ts6-manager](https://github.com/uniskela/ts6-manager) | [@uniskela](https://github.com/uniskela) | Ideas (re-implemented here, not copied): <!-- ERGÄNZEN beim Umsetzen, z. B. Radio Browser, Rechtevergleich, Themes, Bot-Hub, IPTV --> |

## Ideas from this fork reflected elsewhere

Listed so the credit runs both ways. uniskela credits these commits in its tracker issues; "planned" means credited as an idea for later work, not yet shipped there.

| Our change | Our commits | Credited in uniskela/ts6-manager | Status there |
|------------|-------------|----------------------------------|--------------|
| Navidrome / OpenSubsonic as a music source: search, streaming instead of copying, optional mounted music folder, clear errors when a track cannot be started | [`8ff6163`](https://github.com/pol4rfuchs/ts6-manager/commit/8ff6163), [`8d86ff2`](https://github.com/pol4rfuchs/ts6-manager/commit/8d86ff2), [`b964b1a`](https://github.com/pol4rfuchs/ts6-manager/commit/b964b1a), [`793ee0a`](https://github.com/pol4rfuchs/ts6-manager/commit/793ee0a) | [issue #679](https://github.com/uniskela/ts6-manager/issues/679) (scout finding F40) | planned, no version yet |
| Input validation in music bot routes (F43) | [`3e58fcc`](https://github.com/pol4rfuchs/ts6-manager/commit/3e58fcc), [`f7f72f4`](https://github.com/pol4rfuchs/ts6-manager/commit/f7f72f4) | [issue #692](https://github.com/uniskela/ts6-manager/issues/692), tracker [#505](https://github.com/uniskela/ts6-manager/issues/505) | planned |
| Go toolchain floor for the sidecar, GO-2026-6859 (F44) | [`854bf21`](https://github.com/pol4rfuchs/ts6-manager/commit/854bf21) | [PR #712](https://github.com/uniskela/ts6-manager/pull/712), [issue #693](https://github.com/uniskela/ts6-manager/issues/693) | shipped in v1.12.0 |
| WebQuery fixes: query client not moved into its own channel (F41), empty lists answered as empty, not HTTP 502 (F42) | [`c2bbf2d`](https://github.com/pol4rfuchs/ts6-manager/commit/c2bbf2d), [`c21d800`](https://github.com/pol4rfuchs/ts6-manager/commit/c21d800) | [issue #698](https://github.com/uniskela/ts6-manager/issues/698), tracker [#505](https://github.com/uniskela/ts6-manager/issues/505) | planned |

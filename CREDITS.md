# Credits

This fork builds on the original [clusterzx/ts6-manager](https://github.com/clusterzx/ts6-manager) project (MIT).

> When a change directly adapts an external patch, finding or implementation, the same PR should update this file so attribution lands with the code that depends on it.

## Upstream project

- **Author / maintainer:** [@clusterzx](https://github.com/clusterzx) and contributors to `clusterzx/ts6-manager`
- **License:** MIT (see [LICENSE](LICENSE))

## Other forks

| Fork | Author | What we took |
|------|--------|--------------|
| [uniskela/ts6-manager](https://github.com/uniskela/ts6-manager) | [@uniskela](https://github.com/uniskela) | The ecosystem scout and triage across upstream, forks and their issues/PRs ([tracker #508](https://github.com/uniskela/ts6-manager/issues/508), findings F01–F48). Several of the fixes below were surfaced by that work. Ideas were re-implemented here, not copied. |

## Scout and triage

Several findings in this file (F02, F39–F44) were found by the read-only ecosystem scout and triage that uniskela runs over `clusterzx/ts6-manager` and its forks (runs 25 Oct – 23 Nov 2026, tracked in [#508](https://github.com/uniskela/ts6-manager/issues/508)). Without that scout these fixes would likely not have been noticed. Thank you.

## Ideas from this fork reflected elsewhere

Listed so the credit runs both ways. The "Status here" column is this fork's state. "Status there" is the state in `uniskela/ts6-manager`, which credits these commits in its tracker issues. "Planned" there means credited as work for a later release, not yet shipped there.

| Our change | Our commits | Credited in uniskela/ts6-manager | Status here | Status there |
|------------|-------------|----------------------------------|-------------|--------------|
| Navidrome / OpenSubsonic as a music source: search, streaming instead of copying, optional mounted music folder, clear errors when a track cannot be started (F40) | [`8ff6163`](https://github.com/pol4rfuchs/ts6-manager/commit/8ff6163), [`8d86ff2`](https://github.com/pol4rfuchs/ts6-manager/commit/8d86ff2), [`b964b1a`](https://github.com/pol4rfuchs/ts6-manager/commit/b964b1a), [`793ee0a`](https://github.com/pol4rfuchs/ts6-manager/commit/793ee0a) | [issue #679](https://github.com/uniskela/ts6-manager/issues/679) | on `main`, not in a release yet | planned, no version yet |
| Input validation in music bot routes: wrong `songId` / `stationId` and invalid `seconds` answered with 400, partly numeric or fractional ids rejected (F43) | [`3e58fcc`](https://github.com/pol4rfuchs/ts6-manager/commit/3e58fcc), [`f7f72f4`](https://github.com/pol4rfuchs/ts6-manager/commit/f7f72f4), [`0f82589`](https://github.com/pol4rfuchs/ts6-manager/commit/0f82589) | [issue #692](https://github.com/uniskela/ts6-manager/issues/692), tracker [#505](https://github.com/uniskela/ts6-manager/issues/505) | on `main`, not in a release yet | planned for 1.12.2 |
| WebQuery fixes: query client not moved into its own channel for channel messages (F41), empty lists answered as empty, not HTTP 502 (F42) | [`c2bbf2d`](https://github.com/pol4rfuchs/ts6-manager/commit/c2bbf2d), [`c21d800`](https://github.com/pol4rfuchs/ts6-manager/commit/c21d800) | [issue #698](https://github.com/uniskela/ts6-manager/issues/698), tracker [#505](https://github.com/uniskela/ts6-manager/issues/505) | on `main`, not in a release yet | planned for 1.12.3 / 2.0.1 |
| Go toolchain floor for the sidecar, GO-2026-6859 (F44) | [`854bf21`](https://github.com/pol4rfuchs/ts6-manager/commit/854bf21) | [PR #712](https://github.com/uniskela/ts6-manager/pull/712), [issue #693](https://github.com/uniskela/ts6-manager/issues/693) | on `main`, not in a release yet | shipped in v1.12.0 |
| Bounded music bot PCM buffer with backpressure, constant memory (F39) | [`26a8895`](https://github.com/pol4rfuchs/ts6-manager/commit/26a8895) | [issue #700](https://github.com/uniskela/ts6-manager/issues/700) | on `main`, not in a release yet | planned for 2.1.0 |
| Keep below the TeamSpeak 6 query flood limit, readable logs page (F02) | [`cda6bea`](https://github.com/pol4rfuchs/ts6-manager/commit/cda6bea) | tracker [#506](https://github.com/uniskela/ts6-manager/issues/506) | on `main`, not in a release yet | planned for 2.1.0 |

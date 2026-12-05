# Contributing to SignalNews

Thanks for helping. Releases are automatic, driven by the wording of your commit or pull request title, so please follow the convention below.

## Conventional commits

Write the PR title (we squash-merge, so the title becomes the commit) as `type: summary`. CI checks it.

| Prefix | Use it for | Release | Version effect |
|---|---|---|---|
| `fix:` | A bug fix or a dependency update | patch | `1.2.3` -> `1.2.4` |
| `perf:` | A performance improvement | patch | `1.2.3` -> `1.2.4` |
| `feat:` | A new feature | minor | `1.2.3` -> `1.3.0` |
| `BREAKING CHANGE:` footer, or `feat!:` / `fix!:` | An incompatible change (config format, API, volume layout) | major | `1.2.3` -> `2.0.0` |
| `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `style:`, `build:` | Everything else | none | no new version |

A breaking change needs a footer in the commit body:

```
feat: rename the sync endpoint

BREAKING CHANGE: /api/state is now /api/sync; update any scripts that call it.
```

## How a commit becomes a release

1. Your PR is merged to `main`.
2. The **Release** workflow runs the unit tests, then [semantic-release](https://semantic-release.gitbook.io) reads the commits since the last tag and decides the next version.
3. On a release it tags `vX.Y.Z` and writes the GitHub release notes.
4. The container image is not built here. [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker) holds the Dockerfile and the image pipeline; it builds, scans and publishes `ghcr.io/h3nryza/signalnews` for each new release tag.

To preview the next version without releasing, run **Actions > Release > Run workflow** with `dry_run` ticked.

Dependabot uses `fix:` for npm updates, so those cut a patch release by themselves. It uses `ci:` for GitHub Actions updates, which does not.

## Before you open a PR

```bash
npm ci
npm test            # unit tests
npm run test:e2e    # browser tests (needs: npx playwright install chromium)
```

The **Security** workflow runs on every push and PR: Gitleaks and TruffleHog scan the full history for secrets, Trivy scans the source, dependencies and config. Never commit real tokens. If a scanner flags a genuine test fixture, add a narrow allowlist entry with a comment saying why (`.gitleaks.toml`, `.trivyignore`).

## Pinned actions

Every third-party GitHub Action is pinned to a full commit SHA with a `# vX.Y.Z` comment. Dependabot proposes updates; do not switch back to tags.

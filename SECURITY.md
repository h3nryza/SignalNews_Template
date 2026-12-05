# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue. Use GitHub's private vulnerability reporting:
**[Report a vulnerability](https://github.com/h3nryza/SignalNews/security/advisories/new)** (the Security tab, then "Report a vulnerability").

Include what you found, how to reproduce it, and the version or image tag. You will get a reply within a few days, and a fix for a confirmed issue is released as a patch version.

## Supported versions

Only the latest release (`ghcr.io/h3nryza/signalnews:latest`) receives fixes.

## What is already in place

- Secret scanning with push protection, Dependabot alerts and updates, and CodeQL are on.
- Every push, PR and week: Gitleaks and TruffleHog (full git history) and Trivy (source, dependencies, config).
- The container image is built in [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker), where every image is scanned with Trivy before it is pushed and carries build provenance and an SBOM.
- GitHub Actions are pinned to commit SHAs; Trivy runs from an image pinned by digest.

## Hardening your own deployment

Set `ADMIN_TOKEN` and `SYNC_TOKEN`, and put the container behind HTTPS if it is reachable from the internet. `GET /api/config` is unauthenticated, so keep secrets out of `feeds.yaml`.

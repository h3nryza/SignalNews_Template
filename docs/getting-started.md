# Getting started

There are three ways into SignalNews, and they suit different people. If you just want to read your news, run the container. If you want a free site on the web that rebuilds itself every day, fork the repository and use GitHub Pages. If you want to change the code, clone it and run it locally. Pick the section that fits and ignore the rest.

- [Run it with Docker in two minutes](#run-it-with-docker-in-two-minutes)
- [Your own site on GitHub Pages](#your-own-site-on-github-pages)
- [Hack on it locally](#hack-on-it-locally)

## Run it with Docker in two minutes

You need Docker and a free port 8080. The image is multi-arch, so it runs the same on an Intel laptop, an Apple-silicon Mac and a Raspberry Pi.

### The one-liner

This pulls the latest release, starts it in the background and keeps your collected stories and your subscriptions in two named volumes.

```bash
docker run -d --name signalnews -p 8080:8080 \
  -v signalnews-data:/data -v signalnews-config:/config \
  ghcr.io/h3nryza/signalnews:latest
```

Open <http://localhost:8080>. The first collection starts straight away and takes about 15 seconds, so the reader may be empty for a moment. To check that the server is up, ask the health endpoint.

```bash
curl http://localhost:8080/api/health
```

You should get one line of JSON like this one, taken from a container thirty seconds after start (yours will have real times once the first collection finishes):

```json
{"ok":true,"mode":"container","lastCollect":null,"nextCollect":null,"collecting":false,"lastRun":null,"syncProtected":false,"adminEnabled":false,"uptimeSec":1}
```

`syncProtected` and `adminEnabled` are the two to watch. Both are `false` until you set tokens, which is the next step.

### Compose with a .env file

The Compose file and the example settings live in [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker), the repository that builds the image. I'd move to Compose as soon as you want tokens, because the settings live in a file instead of a long command. This downloads the compose file and the example settings, copies the example to `.env`, and starts the container.

```bash
curl -fsSLO https://raw.githubusercontent.com/h3nryza/SignalNewsDocker/main/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/h3nryza/SignalNewsDocker/main/.env.example
cp .env.example .env
docker compose up -d
```

Compose reads `.env` on its own. Never commit that file. If you ran the one-liner first, remove that container with `docker rm -f signalnews` before this step, because both use the name `signalnews` and port 8080. Compose prefixes volume names with the folder name, so it starts with fresh volumes rather than the ones the one-liner made. Copy your `feeds.yaml` across (see the next two sections) if you'd already edited it.

### Your first collection

On a fresh volume the container collects once at start-up, then every day at `collect_time` in `feeds.yaml` (04:00 UTC by default). If the last collection is under 24 hours old when the container starts, it leaves it alone. To force one, you need `ADMIN_TOKEN` set (below), then run:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:8080/api/collect
```

The server answers `{"ok":true,"started":true}` with status 202 and collects in the background. Watch `collecting` and `lastRun` in `/api/health` to see it finish.

### Edit your subscriptions

You have two ways to change what SignalNews follows.

1. Open the builder at <http://localhost:8080/builder.html>, make your changes, type your `ADMIN_TOKEN` into the token box and press **Save to server**. The server validates the YAML and refuses to save a broken file.
2. Edit `/config/feeds.yaml` directly. It's in the `signalnews-config` volume, and `docker cp` copies it out and back in.

```bash
docker cp signalnews:/config/feeds.yaml ./feeds.yaml
# edit it, then:
docker cp ./feeds.yaml signalnews:/config/feeds.yaml
```

The container seeds `/config/feeds.yaml` from the built-in default the first time it starts, and never overwrites it after that. New sources show up at the next collection, or straight away if you trigger one.

### Tokens

Generate each token with `openssl rand -hex 32` and put it in `.env`, then run `docker compose up -d` again so the container picks it up.

- `ADMIN_TOKEN` turns on **Save to server**, the source tester in the builder, and `POST /api/collect`. Leave it empty and those are off, which is the safe default.
- `SYNC_TOKEN` protects `GET` and `PUT /api/sync`, the endpoint that carries your read state, stars and tags between devices. Leave it empty and anyone who can reach the port can read and write your state, so set it before you expose the port beyond your own machine.

To start syncing, open **Settings > Sync** in the reader on your server's address. It should say **Your SignalNews server: Detected**. Paste the `SYNC_TOKEN` and press **Save**. The [user guide](user-guide.md#sync) covers the other sync options (a private Gist, or an export file).

### Pin a version

`latest` always means the newest release, never a work-in-progress build. For anything you care about I'd pin a minor tag such as `:1.2`. You then get every patch (security fixes included) and none of the feature changes until you decide.

| Tag | What you get |
|---|---|
| `:1.2.2` | Exactly that release. Never moves. |
| `:1.2` | The newest patch of 1.2. A good default for production. |
| `:1` | The newest 1.x release. |
| `:latest` | The newest release of any version. |
| `:edge` | The tip of `main`, built on every push. For trying a fix before it ships. |
| `:sha-abc1234` | One specific commit. |

Change the `image:` line in `docker-compose.yml` to switch. For the one-liner, change the tag at the end.

### Upgrade

This pulls the newest image for your tag and recreates the container. Your volumes are untouched.

```bash
docker compose pull && docker compose up -d
```

If you used the one-liner, stop and remove the container, pull, and run the one-liner again with the same volume names.

```bash
docker rm -f signalnews && docker pull ghcr.io/h3nryza/signalnews:latest
```

### Behind a corporate TLS proxy

Zscaler and similar proxies re-sign HTTPS traffic with their own certificate, and Node rejects it. Every feed then fails with `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`. Give the container your proxy's root certificate (a PEM file) and tell Node to trust it. In `docker-compose.yml`, uncomment the `./corp-ca.pem` volume line and the `NODE_EXTRA_CA_CERTS` line, then run `docker compose up -d`. With plain `docker run`, add two flags:

```bash
docker run -d --name signalnews -p 8080:8080 \
  -v signalnews-data:/data -v signalnews-config:/config \
  -v "$PWD/corp-ca.pem:/certs/ca.pem:ro" -e NODE_EXTRA_CA_CERTS=/certs/ca.pem \
  ghcr.io/h3nryza/signalnews:latest
```

If you build the image yourself (from SignalNewsDocker) behind the same proxy, `apk upgrade` in the Dockerfile will fail for the same reason. Pull the published image instead.

### Back up your data

There are two volumes, and both are small. `signalnews-config` holds your `feeds.yaml`, which is the one you can't recreate. `signalnews-data` holds collected stories (rebuilt by the next collection) and synced reader state (not rebuildable). This writes both into one tarball in the current folder.

```bash
docker run --rm -v signalnews-data:/data:ro -v signalnews-config:/config:ro \
  -v "$PWD:/backup" alpine tar czf /backup/signalnews-backup.tgz /data /config
```

To restore into empty volumes, run the same command with `tar xzf /backup/signalnews-backup.tgz -C /` and the volumes mounted read-write.

### Troubleshooting

| What you see | Why | What to do |
|---|---|---|
| The page loads but there are no stories | The first collection hasn't finished | Wait 15 to 30 seconds. Check `lastRun` in `/api/health`, and `docker logs signalnews` |
| Every source shows `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` | A TLS-inspecting proxy | Set up `NODE_EXTRA_CA_CERTS` as above |
| **Save to server** says "Saving is disabled" | `ADMIN_TOKEN` is empty | Set it in `.env` and run `docker compose up -d` |
| **Save to server** says "Wrong or missing admin token" | The token in the box differs from the server's | Paste the exact value from `.env` |
| `bind: address already in use` | Something else holds port 8080 | Change the left side of the mapping, for example `-p 9090:8080` |
| `POST /api/collect` returns 409 | A collection is already running, or the server was started with `--no-collect` | Wait for `collecting` to turn `false` |
| Sync says it can't find the server | You opened the GitHub Pages copy, not the container address | Open `http://localhost:8080` |
| A YouTube transcript is missing | YouTube blocks most transcript downloads | Set `transcripts: true` in `feeds.yaml` when self-hosting, and see [problems](problems.md) |
| The container is `unhealthy` | The server isn't answering `/api/health` | `docker logs signalnews` and look for the first error line |

## Your own site on GitHub Pages

This path costs nothing and needs no server. GitHub runs the collector every morning and publishes the result as a static site. You lose the container extras (server-side sync and saving from the builder), but you can still sync through a private Gist.

1. Fork `h3nryza/SignalNews` to your account.
2. In your fork, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and enable workflows if GitHub asks.
4. Edit `feeds.yaml`. Three values in `settings:` point at my site and need to be yours.

   ```yaml
   settings:
     site_url: https://YOU.github.io/SignalNews/   # your Pages address, with the trailing slash
     repo: YOU/SignalNews                          # your fork
     gtm_id: GTM-XXXXXXX                           # your own tag id, or delete the line
   ```

   `gtm_id` is a Google Tag Manager or GA4 id. It only loads on the host named in `site_url`, and visitors have to opt in first. If you don't run analytics, delete the line.
5. Commit to `main`, then open **Actions > Collect & deploy > Run workflow**. The first run takes a few minutes.

Your site appears at `https://YOU.github.io/SignalNews/` (the repository name is part of the address unless you use a custom domain). The builder is at `/builder.html` on the same site, but it can't save to a server. It gives you the YAML to paste into `feeds.yaml`.

### What the schedule does

The **Collect & deploy** workflow runs at 04:00 UTC every day, and on every push to `main`. It runs the unit tests, collects every source, builds `dist/` and publishes it to Pages. Collected stories are saved to a `data` branch in your fork between runs, which is how the site holds 30 or 90 days of history without cluttering `main`. A failed collection doesn't take the site down: the workflow publishes the data it already has.

### A custom domain

Set a repository variable (**Settings > Secrets and variables > Actions > Variables**) named `CUSTOM_DOMAIN`, for example `news.example.com`. The build writes a `CNAME` file for it. Add the matching DNS record at your provider, and set `site_url` in `feeds.yaml` to the new address.

### Spotify shows

Spotify needs credentials. Create an app at <https://developer.spotify.com/dashboard>, then add two repository secrets, `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`. The workflow passes them to the collector. Without them, `spotify` sources are skipped and everything else still works.

## Hack on it locally

You need Node.js 20 or newer (CI uses 22). The only runtime dependencies are `cheerio`, `fast-xml-parser`, `js-yaml` and `sanitize-html`, so the install is quick.

### Run it

`npm ci` installs exactly what's in the lockfile. `npm run sample` writes deterministic sample stories into `data/`, so you don't need a network. `npm run dev` builds `dist/` and starts the server on port 8080 with collection switched off.

```bash
npm ci
npm run sample
npm run dev
```

You should see `SignalNews listening on http://localhost:8080` and a reader full of sample stories. Edit anything under `web/`, then restart `npm run dev` to rebuild `dist/`.

The other scripts you'll use:

| Command | What it does |
|---|---|
| `npm run collect` | Collects the real sources in `feeds.yaml` into `data/` (needs a network) |
| `npm run validate` | Checks `feeds.yaml` and prints errors with line numbers |
| `npm run build` | Assembles `dist/` from `web/`, `data/` and `feeds.yaml` |
| `npm run serve` | Runs the self-hosting server against `dist/` and `data/` |

### Test it

Unit tests use Node's built-in runner. The browser tests use Playwright on a phone (390 by 844), a tablet (820 by 1180) and a desktop (1440 by 900) viewport. Install the browser once.

```bash
npm test
npx playwright install chromium
npm run test:e2e
```

CI runs both on every pull request.

### Commit messages become versions

Releases are automatic and they read your commit messages, so the wording matters. Write the pull request title as `type: summary` (we squash-merge, so the title becomes the commit, and CI checks it).

| Prefix | Release |
|---|---|
| `fix:`, `perf:` | patch, 1.2.2 to 1.2.3 |
| `feat:` | minor, 1.2.2 to 1.3.0 |
| `feat!:` or a `BREAKING CHANGE:` footer | major, 1.2.2 to 2.0.0 |
| `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `style:`, `build:` | none |

A release tags `vX.Y.Z` and writes the release notes. The container image for that tag is built, scanned and published by [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker). [CONTRIBUTING.md](../CONTRIBUTING.md) has the full rules.

To see the version a push would produce without releasing anything, open **Actions > Release > Run workflow** and tick `dry_run`.

### The design check

The interface is checked with [Impeccable](https://github.com/pbakaus/impeccable), which lives in `.claude/skills/impeccable`. Start the app, then point the detector at the pages you changed. Anything it flags is worth reading before you open a pull request.

```bash
npm run dev
DO_NOT_TRACK=1 .claude/skills/impeccable/scripts/impeccable detect \
  http://localhost:8080/ http://localhost:8080/builder.html http://localhost:8080/news.html
```

### Build the image yourself

The Dockerfile lives in [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker). Clone it next to this checkout and follow its README to build an image from your local code. It needs network access to Alpine's package mirrors, so on a corporate TLS proxy it will fail at `apk upgrade`.

## Where next

The [user guide](user-guide.md) covers subscriptions, the query language and the builder in detail. [Architecture](architecture.md) documents the `feeds.yaml` schema, the data format and the container API. If something misbehaves, check [problems](problems.md) first.

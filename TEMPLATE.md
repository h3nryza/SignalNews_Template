# Using the SignalNews template

This repository is a GitHub template of [SignalNews](https://github.com/h3nryza/SignalNews). Use it to start your own news desk with your own subscriptions, published free on GitHub Pages. You get the full reader, collector, builder and pipelines, with the original owner's site address and analytics id removed.

## 1. Create your repository

Choose **Use this template > Create a new repository** at the top of this page (or `gh repo create your-repo --template h3nryza/SignalNews_Template --public`). Forking works too, but a template gives you a clean history that is yours.

The daily collection and Pages deploy are GitHub Actions, so a public repository gets them free.

## 2. Turn on GitHub Pages

In your new repository, open **Settings > Pages** and set **Source** to **GitHub Actions**. Then open **Settings > Actions > General** and, under **Workflow permissions**, choose **Read and write permissions** so the collector can save its history to the `data` branch.

## 3. Make it yours

Edit `feeds.yaml`. These three settings are commented out in the template:

```yaml
settings:
  title: My News
  site_url: https://your-name.github.io/your-repo/
  repo: your-name/your-repo
  # gtm_id: GTM-XXXXXXX   # only if you want analytics; visitors are asked first
```

Then replace the sample subscriptions with your own. You can do it by hand, or open `builder.html` on your published site, import an OPML file from Feedly or Inoreader, and copy the YAML it produces.

Change these too before you share the site:

| File | What to change |
|---|---|
| `web/privacy.html` | The responsible party and contact details. It names the original owner. |
| `collector/lib/http.js` | `USER_AGENT`: point the `+https://…` link at your repository, so site owners know who is reading their feeds. |
| `README.md`, `docs/` | Links to `h3nryza/SignalNews` in badges and guides. |
| `docs/log.md`, `docs/newsletter/` | The news page and weekly newsletter are built from these. Clear them, or keep them as the upstream history. |
| `LICENSE` | Add your name next to the original copyright if you change the code. |

## 4. Push and wait

Commit to `main`. The **Collect & deploy** workflow runs the collector and publishes the site; after that it runs every day at 04:00 UTC. Your site appears at the `site_url` you set.

## Optional

- **Spotify shows:** add `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` as repository secrets.
- **Custom domain:** set the `CUSTOM_DOMAIN` repository variable and point your DNS at GitHub Pages.
- **Releases:** the **Release** workflow tags versions from conventional commit messages (`feat:`, `fix:`). Its "Notify SignalNewsDocker" step does nothing unless you add a `DOCKER_REPO_TOKEN` secret, so you can leave it or delete it.
- **Self-hosting in a container:** the Dockerfile and Compose file are in [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker). Its `scripts/fetch-source.sh ../your-repo` builds an image from your copy.

## Moving an existing setup in

If you already run SignalNews or another reader:

- **Your `feeds.yaml`** from an earlier SignalNews copy drops straight in.
- **Another reader:** export OPML and import it in the builder.
- **Reading state** (read, starred, tags) lives in each browser, not in the repository. Use **Settings > Sync > Export** on the old site and **Import** on the new one, or connect both to the same GitHub Gist.

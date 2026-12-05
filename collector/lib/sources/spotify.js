

async function token(ctx) {
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = ctx.env;
  if (ctx.cache.has('spotify:token')) return ctx.cache.get('spotify:token');
  const p = (async () => {
    const r = await ctx.http.get('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      accept: 'application/json',
    });
    return JSON.parse(r.text).access_token;
  })();
  ctx.cache.set('spotify:token', p);
  return p;
}

export default {
  type: 'spotify',
  async collect(source, ctx) {
    if (!ctx.env.SPOTIFY_CLIENT_ID || !ctx.env.SPOTIFY_CLIENT_SECRET) {
      return { skipped: 'Spotify needs SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET environment variables' };
    }
    const tk = await token(ctx);
    const auth = { authorization: `Bearer ${tk}` };
    const limit = Math.min(source.max_items ?? 40, 50);
    const [show, eps] = await Promise.all([
      ctx.http.json(`https://api.spotify.com/v1/shows/${encodeURIComponent(source.show)}?market=ZA`, { headers: auth }).catch(() => null),
      ctx.http.json(`https://api.spotify.com/v1/shows/${encodeURIComponent(source.show)}/episodes?market=ZA&limit=${limit}`, { headers: auth }),
    ]);
    const entries = (eps.items ?? []).filter(Boolean).map((e) => ({
      title: e.name, url: e.external_urls?.spotify ?? `https://open.spotify.com/episode/${e.id}`, guid: `spotify:${e.id}`,
      author: show?.publisher ?? null, summaryHtml: e.description ?? '', published: e.release_date,
      image: e.images?.[0]?.url ?? null, type: 'podcast', lang: e.language ?? null,
      media: { kind: 'spotify', url: e.external_urls?.spotify, embedUrl: `https://open.spotify.com/embed/episode/${e.id}`, duration: e.duration_ms ? Math.round(e.duration_ms / 1000) : null },
      popularity: null,
    }));
    return { entries, title: show?.name ?? null, siteUrl: show?.external_urls?.spotify ?? `https://open.spotify.com/show/${source.show}`, feedUrl: `https://api.spotify.com/v1/shows/${source.show}/episodes` };
  },
};

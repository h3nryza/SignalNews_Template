// Polite HTTP client: native fetch, timeout, retries with backoff, global
// concurrency limit and per-host spacing. A fake `fetch` can be injected (tests).

export const USER_AGENT = 'SignalNewsBot/1.0 (+https://github.com/h3nryza/SignalNews)';

export class HttpError extends Error {
  constructor(message, { status = 0, url = '', cause } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    if (cause) this.cause = cause;
  }
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decodeBody(buf, contentType = '') {
  let charset = (/charset=["']?([\w-]+)/i.exec(contentType) || [])[1];
  if (!charset) {
    const head = Buffer.from(buf.subarray(0, 2048)).toString('latin1');
    charset = (/<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(head) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

export function createHttp(opts = {}) {
  const fetchFn = opts.fetch ?? globalThis.fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const timeoutMs = opts.timeoutMs ?? 20000;
  const retries = opts.retries ?? 2;
  const concurrency = opts.concurrency ?? 6;
  const hostGapMs = opts.hostGapMs ?? 150;
  const maxBytes = opts.maxBytes ?? 8 * 1024 * 1024;
  const ua = opts.userAgent ?? USER_AGENT;

  let active = 0;
  const waiting = [];
  const hostNext = new Map();
  const stats = { requests: 0, retries: 0, failures: 0 };

  const acquire = () => new Promise((resolve) => {
    if (active < concurrency) { active++; resolve(); } else waiting.push(resolve);
  });
  const release = () => {
    const next = waiting.shift();
    if (next) next(); else active--;
  };

  async function politeness(url) {
    let host = '';
    try { host = new URL(url).host; } catch { return; }
    const now = Date.now();
    const at = Math.max(now, hostNext.get(host) ?? 0);
    hostNext.set(host, at + hostGapMs);
    if (at > now) await sleep(at - now);
  }

  async function once(url, init) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? timeoutMs);
    try {
      const res = await fetchFn(url, {
        method: init.method ?? 'GET',
        redirect: 'follow',
        signal: ctrl.signal,
        headers: { 'user-agent': ua, accept: init.accept ?? '*/*', 'accept-language': 'en;q=0.9', ...(init.headers ?? {}) },
        body: init.body,
      });
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > maxBytes) throw new HttpError(`response too large (${buf.length} bytes)`, { status: res.status, url });
      return { res, buf };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Returns { ok, status, url, headers, contentType, text }. Throws HttpError on network failure or non-2xx (unless opts.allowStatus). */
  async function get(url, init = {}) {
    const maxRetries = init.retries ?? retries;
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      await acquire();
      let out;
      try {
        await politeness(url);
        stats.requests++;
        const { res, buf } = await once(url, init);
        const contentType = res.headers?.get?.('content-type') ?? '';
        out = { ok: res.ok, status: res.status, url: res.url || url, headers: res.headers, contentType, text: decodeBody(buf, contentType) };
      } catch (e) {
        lastErr = e instanceof HttpError ? e : new HttpError(e.name === 'AbortError' ? `timed out after ${(init.timeoutMs ?? timeoutMs) / 1000}s` : `network error: ${e.cause?.code ?? e.message}`, { url, cause: e });
        out = null;
      } finally {
        release();
      }
      if (out) {
        if (out.ok || init.allowStatus) return out;
        const retryable = out.status >= 500 || out.status === 429 || out.status === 408;
        const challenge = /just a moment|cf-chl|attention required/i.test(out.text.slice(0, 600));
        lastErr = new HttpError(challenge ? `HTTP ${out.status}: blocked by the site's bot protection (${url})` : out.status === 429 ? `HTTP 429: rate limited by ${new URL(url).host}` : `HTTP ${out.status} for ${url}`, { status: out.status, url });
        if (!retryable) break;
        if (attempt < maxRetries) {
          stats.retries++;
          const ra = Number(out.headers?.get?.('retry-after'));
          await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 10000) : 500 * 2 ** attempt + Math.random() * 200);
          continue;
        }
      } else if (attempt < maxRetries) {
        stats.retries++;
        await sleep(500 * 2 ** attempt + Math.random() * 200);
        continue;
      }
    }
    stats.failures++;
    throw lastErr;
  }

  async function json(url, init = {}) {
    const r = await get(url, { accept: 'application/json', ...init });
    try { return JSON.parse(r.text); } catch { throw new HttpError(`invalid JSON from ${url}`, { status: r.status, url }); }
  }

  return { get, text: async (u, i) => (await get(u, i)).text, json, stats };
}

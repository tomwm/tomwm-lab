// Polite HTTP for data providers: one request at a time per host with a
// minimum gap, retries with backoff on 429/5xx, and an honest User-Agent.

const lastCall = new Map<string, number>();

export type FetchOpts = {
  minGapMs: number;
  userAgent: string;
  retries?: number;
  accept?: string;
  timeoutMs?: number;
};

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Like politeFetch but reads the body inside the retry loop, so a slow or
 * stalled download is retried too (SEC responses can take 20+ seconds).
 */
export async function politeFetchText(url: string, opts: FetchOpts): Promise<string> {
  const retries = opts.retries ?? 3;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await politeFetch(url, { ...opts, retries: 0 });
      return await res.text();
    } catch (err) {
      if (err instanceof HttpError && err.status < 500 && err.status !== 429) throw err;
      if (attempt >= retries) throw err;
      await sleep(2000 * 2 ** attempt);
    }
  }
}

export async function politeFetch(url: string, opts: FetchOpts): Promise<Response> {
  const host = new URL(url).host;
  const retries = opts.retries ?? 3;
  for (let attempt = 0; ; attempt++) {
    const wait = (lastCall.get(host) ?? 0) + opts.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall.set(host, Date.now());
    let res: Response | undefined;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": opts.userAgent, Accept: opts.accept ?? "*/*", "Accept-Encoding": "gzip, deflate" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      });
    } catch (err) {
      if (attempt >= retries) throw err;
    }
    if (res) {
      if (res.ok) return res;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= retries) throw new HttpError(res.status, url);
    }
    await sleep(1000 * 2 ** attempt);
  }
}

/** Generic UA for public sources that don't ask for contact details. */
export const GENERIC_UA = "AlphaLab/0.1 (personal research; non-commercial)";

/** The SEC requires a declared contact; it comes only from the environment. */
export function edgarUserAgent(): string {
  const ua = process.env.EDGAR_USER_AGENT;
  if (!ua || !ua.includes("@")) {
    throw new Error("EDGAR_USER_AGENT is not set (name and contact email). See docs/DECISIONS.md D5.");
  }
  return ua;
}

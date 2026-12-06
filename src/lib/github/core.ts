/**
 * GitHub repository sync core (build-time only on this site).
 *
 * Used by scripts/fetch-github-projects.ts, which GitHub Actions runs every
 * 6 hours. Only the public, unauthenticated REST API is used; the optional
 * GITHUB_TOKEN (Actions' built-in one) merely raises the rate limit and is
 * never read by, or bundled into, any page.
 */

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const GITHUB_API = "https://api.github.com";

/** The subset of the GitHub repo payload that we read. */
export type RawRepo = {
  name?: unknown;
  full_name?: unknown;
  description?: unknown;
  html_url?: unknown;
  homepage?: unknown;
  language?: unknown;
  topics?: unknown;
  stargazers_count?: unknown;
  forks_count?: unknown;
  pushed_at?: unknown;
  updated_at?: unknown;
  archived?: unknown;
  fork?: unknown;
  size?: unknown;
  private?: unknown;
};

export type GithubRepo = {
  name: string;
  description: string | null;
  url: string;
  homepage: string | null;
  language: string | null;
  topics: string[];
  stars: number;
  forks: number;
  /** Last push (real activity). Falls back to updated_at. ISO string. */
  pushedAt: string;
  updatedAt: string;
  archived: boolean;
  fork: boolean;
  /** True when GitHub reports size 0 (no commits / no content). */
  empty: boolean;
};

export type Snapshot = {
  schemaVersion: number;
  username: string;
  /** When the repository data last actually changed (null = never synced). */
  generatedAt: string | null;
  /** ETag of page 1 of the repo listing, used for conditional requests. */
  etag: string | null;
  /** Set when the most recent sync attempt failed; data above is the last good copy. */
  lastError: { at: string; kind: SyncErrorKind; message: string } | null;
  repos: GithubRepo[];
};

export type SyncErrorKind = "rate-limit" | "network" | "http" | "invalid";

export class GithubSyncError extends Error {
  kind: SyncErrorKind;
  /** Epoch ms when a rate limit resets, if GitHub told us. */
  resetAt: number | null;
  status: number | null;

  constructor(
    kind: SyncErrorKind,
    message: string,
    extra: { resetAt?: number | null; status?: number | null } = {},
  ) {
    super(message);
    this.name = "GithubSyncError";
    this.kind = kind;
    this.resetAt = extra.resetAt ?? null;
    this.status = extra.status ?? null;
  }
}

export function emptySnapshot(username: string): Snapshot {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    username,
    generatedAt: null,
    etag: null,
    lastError: null,
    repos: [],
  };
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Convert one raw GitHub repo into our trimmed shape. Returns null when unusable. */
export function normalizeRepo(raw: RawRepo): GithubRepo | null {
  const name = str(raw?.name);
  const url = str(raw?.html_url);
  if (!name || !url || raw.private === true) return null;
  const updatedAt = str(raw.updated_at) ?? str(raw.pushed_at);
  const pushedAt = str(raw.pushed_at) ?? updatedAt;
  if (!updatedAt || !pushedAt) return null;
  const topics = Array.isArray(raw.topics)
    ? raw.topics.filter((t): t is string => typeof t === "string" && t.length > 0)
    : [];
  return {
    name,
    description: str(raw.description),
    url,
    homepage: str(raw.homepage),
    language: str(raw.language),
    topics,
    stars: num(raw.stargazers_count),
    forks: num(raw.forks_count),
    pushedAt,
    updatedAt,
    archived: raw.archived === true,
    fork: raw.fork === true,
    empty: raw.size === 0,
  };
}

export type FetchReposOptions = {
  username: string;
  fetchImpl?: typeof fetch;
  /** Server-side only. Never pass a token from frontend code. */
  token?: string;
  /** ETag from the previous run; a 304 means "nothing changed". */
  etag?: string | null;
  perPage?: number;
  maxPages?: number;
  timeoutMs?: number;
  /** Retries for network errors / 5xx (not for rate limits). */
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type FetchReposResult =
  { status: "ok"; repos: GithubRepo[]; etag: string | null } | { status: "not-modified" };

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function requestPage(url: string, opts: FetchReposOptions, etag: string | null) {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const retries = opts.retries ?? 2;
  const sleep = opts.sleep ?? defaultSleep;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (etag) headers["If-None-Match"] = etag;

  let lastErr: GithubSyncError | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));
    let res: Response;
    try {
      res = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
    } catch (e) {
      lastErr = new GithubSyncError(
        "network",
        `Network error while contacting GitHub: ${e instanceof Error ? e.message : String(e)}`,
      );
      continue;
    }

    if (res.status === 304) return { res, notModified: true as const };
    if (res.ok) return { res, notModified: false as const };

    const remaining = res.headers.get("x-ratelimit-remaining");
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const retryAfter = Number(res.headers.get("retry-after"));
    const limited =
      res.status === 429 || (res.status === 403 && (remaining === "0" || retryAfter > 0));
    if (limited) {
      const resetAt =
        Number.isFinite(reset) && reset > 0
          ? reset * 1000
          : Number.isFinite(retryAfter) && retryAfter > 0
            ? Date.now() + retryAfter * 1000
            : null;
      throw new GithubSyncError("rate-limit", "GitHub API rate limit reached.", {
        resetAt,
        status: res.status,
      });
    }
    if (res.status >= 500) {
      lastErr = new GithubSyncError("http", `GitHub responded with ${res.status}.`, {
        status: res.status,
      });
      continue; // retry
    }
    // 404 (user not found), 403 other, 401 bad token... not retryable.
    throw new GithubSyncError("http", `GitHub responded with ${res.status}.`, {
      status: res.status,
    });
  }
  throw lastErr ?? new GithubSyncError("network", "Unknown network failure.");
}

/**
 * Fetch every public repo owned by `username` (paginated, newest push first).
 * Throws GithubSyncError on any failure; callers decide how to fall back.
 */
export async function fetchPublicRepos(opts: FetchReposOptions): Promise<FetchReposResult> {
  const perPage = opts.perPage ?? 100;
  const maxPages = opts.maxPages ?? 5;
  const base = `${GITHUB_API}/users/${encodeURIComponent(opts.username)}/repos`;
  const repos: GithubRepo[] = [];
  let firstEtag: string | null = null;

  for (let page = 1; page <= maxPages; page++) {
    const url = `${base}?type=owner&sort=pushed&direction=desc&per_page=${perPage}&page=${page}`;
    const { res, notModified } = await requestPage(
      url,
      opts,
      page === 1 ? (opts.etag ?? null) : null,
    );
    if (notModified) return { status: "not-modified" };

    if (page === 1) firstEtag = res.headers.get("etag");
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new GithubSyncError("invalid", "GitHub returned a response that is not valid JSON.");
    }
    if (!Array.isArray(body)) {
      throw new GithubSyncError("invalid", "GitHub returned an unexpected response shape.");
    }
    for (const raw of body) {
      const repo = normalizeRepo(raw as RawRepo);
      if (repo) repos.push(repo);
    }
    if (body.length < perPage) break;
  }
  return { status: "ok", repos, etag: firstEtag };
}

/** Stable comparison of the data that matters (ignores bookkeeping fields). */
export function sameRepos(a: GithubRepo[], b: GithubRepo[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type SyncOutcome = {
  snapshot: Snapshot;
  /** "updated" data changed, "unchanged" nothing new, "failed" previous data kept. */
  result: "updated" | "unchanged" | "failed";
  error?: GithubSyncError;
};

/**
 * Run one sync attempt against the previous snapshot.
 *
 * - success + changed   -> new repos, new generatedAt
 * - success + unchanged -> previous snapshot returned untouched (no churn)
 * - failure             -> previous repos preserved; only lastError is set
 */
export async function syncSnapshot(
  previous: Snapshot,
  opts: FetchReposOptions & { now?: () => Date },
): Promise<SyncOutcome> {
  const now = (opts.now ?? (() => new Date()))();
  try {
    const out = await fetchPublicRepos({
      ...opts,
      // Only use the ETag shortcut when we actually hold data to fall back on.
      etag: previous.generatedAt && previous.repos.length ? previous.etag : null,
    });
    if (out.status === "not-modified") {
      return { snapshot: clearError(previous), result: "unchanged" };
    }
    if (sameRepos(previous.repos, out.repos)) {
      return {
        snapshot: { ...clearError(previous), etag: out.etag ?? previous.etag },
        result: "unchanged",
      };
    }
    return {
      snapshot: {
        schemaVersion: SNAPSHOT_SCHEMA_VERSION,
        username: opts.username,
        generatedAt: now.toISOString(),
        etag: out.etag,
        lastError: null,
        repos: out.repos,
      },
      result: "updated",
    };
  } catch (e) {
    const error =
      e instanceof GithubSyncError
        ? e
        : new GithubSyncError("network", e instanceof Error ? e.message : String(e));
    return {
      snapshot: {
        ...previous,
        lastError: { at: now.toISOString(), kind: error.kind, message: error.message },
      },
      result: "failed",
      error,
    };
  }
}

function clearError(s: Snapshot): Snapshot {
  return s.lastError ? { ...s, lastError: null } : s;
}

/** Validate untrusted JSON (bundled file, localStorage) before using it. */
export function parseSnapshot(input: unknown, username: string): Snapshot {
  if (!input || typeof input !== "object") return emptySnapshot(username);
  const o = input as Record<string, unknown>;
  if (o.schemaVersion !== SNAPSHOT_SCHEMA_VERSION || !Array.isArray(o.repos)) {
    return emptySnapshot(username);
  }
  const repos = o.repos
    .map((r) => normalizeFromSnapshot(r))
    .filter((r): r is GithubRepo => r !== null);
  const le = o.lastError as Snapshot["lastError"];
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    username: typeof o.username === "string" ? o.username : username,
    generatedAt: typeof o.generatedAt === "string" ? o.generatedAt : null,
    etag: typeof o.etag === "string" ? o.etag : null,
    lastError:
      le && typeof le === "object" && typeof le.at === "string" && typeof le.message === "string"
        ? le
        : null,
    repos,
  };
}

function normalizeFromSnapshot(r: unknown): GithubRepo | null {
  if (!r || typeof r !== "object") return null;
  const o = r as Record<string, unknown>;
  if (typeof o.name !== "string" || typeof o.url !== "string" || typeof o.pushedAt !== "string") {
    return null;
  }
  return {
    name: o.name,
    description: str(o.description),
    url: o.url,
    homepage: str(o.homepage),
    language: str(o.language),
    topics: Array.isArray(o.topics)
      ? o.topics.filter((t): t is string => typeof t === "string")
      : [],
    stars: num(o.stars),
    forks: num(o.forks),
    pushedAt: o.pushedAt,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : o.pushedAt,
    archived: o.archived === true,
    fork: o.fork === true,
    empty: o.empty === true,
  };
}

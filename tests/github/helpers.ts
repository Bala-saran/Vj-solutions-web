import type { GithubRepo, RawRepo } from "../../src/lib/github/core";
import type { GithubConfig } from "../../src/data/github-config";

export function rawRepo(name: string, extra: RawRepo = {}): RawRepo {
  return {
    name,
    full_name: `Bala-saran/${name}`,
    description: `${name} description`,
    html_url: `https://github.com/Bala-saran/${name}`,
    homepage: null,
    language: "TypeScript",
    topics: [],
    stargazers_count: 0,
    forks_count: 0,
    pushed_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived: false,
    fork: false,
    size: 120,
    private: false,
    ...extra,
  };
}

export function repo(name: string, extra: Partial<GithubRepo> = {}): GithubRepo {
  return {
    name,
    description: `${name} description`,
    url: `https://github.com/Bala-saran/${name}`,
    homepage: null,
    language: "TypeScript",
    topics: [],
    stars: 0,
    forks: 0,
    pushedAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    archived: false,
    fork: false,
    empty: false,
    ...extra,
  };
}

export function config(extra: Partial<GithubConfig> = {}): GithubConfig {
  return {
    username: "Bala-saran",
    includeForks: false,
    includeArchived: false,
    exclude: [],
    maxAutoProjects: 30,
    featured: [],
    categoryRules: [
      { category: "AI / ML", topics: ["machine-learning"], languages: ["Jupyter Notebook"] },
      { category: "Web", languages: ["HTML", "CSS", "Java", "JavaScript", "TypeScript"] },
    ],
    defaultCategory: "Other",
    techLabels: {},
    hiddenTopics: ["hacktoberfest"],
    ...extra,
  };
}

/** Build a fetch stub from a queue of responders; records every call. */
export function mockFetch(
  responders: Array<(url: string, init: RequestInit) => Response | Promise<Response>>,
) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  let i = 0;
  const fn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, headers: { ...(init.headers as Record<string, string>) } });
    const responder = responders[Math.min(i, responders.length - 1)];
    i += 1;
    return responder(url, init);
  }) as typeof fetch;
  return { fn, calls };
}

export const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...(init.headers as object) },
    ...init,
  });

export const noSleep = async () => {};

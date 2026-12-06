import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  emptySnapshot,
  fetchPublicRepos,
  GithubSyncError,
  normalizeRepo,
  parseSnapshot,
  syncSnapshot,
} from "../../src/lib/github/core";
import type { Snapshot } from "../../src/lib/github/core";
import { json, mockFetch, noSleep, rawRepo, repo } from "./helpers";

describe("normalizeRepo", () => {
  test("keeps every field the portfolio needs", () => {
    const r = normalizeRepo(
      rawRepo("demo", {
        description: "  A demo  ",
        homepage: "https://demo.dev",
        topics: ["react", 5, "api"],
        stargazers_count: 7,
        forks_count: 2,
        pushed_at: "2026-03-01T00:00:00Z",
        updated_at: "2026-03-02T00:00:00Z",
        archived: true,
        fork: true,
      }),
    );
    assert.deepEqual(r, {
      name: "demo",
      description: "A demo",
      url: "https://github.com/Bala-saran/demo",
      homepage: "https://demo.dev",
      language: "TypeScript",
      topics: ["react", "api"],
      stars: 7,
      forks: 2,
      pushedAt: "2026-03-01T00:00:00Z",
      updatedAt: "2026-03-02T00:00:00Z",
      archived: true,
      fork: true,
      empty: false,
    });
  });

  test("flags empty repos (size 0) and nulls blank fields", () => {
    const r = normalizeRepo(
      rawRepo("x", { size: 0, description: "  ", homepage: "", language: null }),
    );
    assert.equal(r?.empty, true);
    assert.equal(r?.description, null);
    assert.equal(r?.homepage, null);
    assert.equal(r?.language, null);
  });

  test("rejects unusable or private entries", () => {
    assert.equal(normalizeRepo({}), null);
    assert.equal(normalizeRepo(rawRepo("p", { private: true })), null);
    assert.equal(normalizeRepo(rawRepo("nourl", { html_url: undefined })), null);
  });
});

describe("fetchPublicRepos", () => {
  test("paginates until a short page and sends API headers", async () => {
    const { fn, calls } = mockFetch([
      () => json([rawRepo("a"), rawRepo("b")], { headers: { etag: 'W/"abc"' } }),
      () => json([rawRepo("c"), rawRepo("d")]),
      () => json([rawRepo("e")]),
    ]);
    const out = await fetchPublicRepos({
      username: "Bala-saran",
      fetchImpl: fn,
      perPage: 2,
      sleep: noSleep,
    });
    assert.equal(out.status, "ok");
    if (out.status !== "ok") return;
    assert.deepEqual(
      out.repos.map((r) => r.name),
      ["a", "b", "c", "d", "e"],
    );
    assert.equal(out.etag, 'W/"abc"');
    assert.equal(calls.length, 3);
    assert.match(calls[0].url, /^https:\/\/api\.github\.com\/users\/Bala-saran\/repos\?/);
    assert.match(calls[0].url, /sort=pushed/);
    assert.match(calls[2].url, /page=3/);
    assert.equal(calls[0].headers.Accept, "application/vnd.github+json");
    assert.equal(calls[0].headers.Authorization, undefined, "no token => no auth header");
  });

  test("uses a token only when explicitly provided (server side)", async () => {
    const { fn, calls } = mockFetch([() => json([])]);
    await fetchPublicRepos({ username: "u", fetchImpl: fn, token: "t0ken" });
    assert.equal(calls[0].headers.Authorization, "Bearer t0ken");
  });

  test("conditional request: 304 means not-modified", async () => {
    const { fn, calls } = mockFetch([() => new Response(null, { status: 304 })]);
    const out = await fetchPublicRepos({ username: "u", fetchImpl: fn, etag: 'W/"abc"' });
    assert.equal(out.status, "not-modified");
    assert.equal(calls[0].headers["If-None-Match"], 'W/"abc"');
  });

  test("detects rate limits (403 + remaining 0) and does not retry", async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const { fn, calls } = mockFetch([
      () =>
        new Response("{}", {
          status: 403,
          headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
        }),
    ]);
    await assert.rejects(
      fetchPublicRepos({ username: "u", fetchImpl: fn, sleep: noSleep }),
      (e: unknown) =>
        e instanceof GithubSyncError && e.kind === "rate-limit" && e.resetAt === reset * 1000,
    );
    assert.equal(calls.length, 1);
  });

  test("429 is a rate limit too (Retry-After honoured)", async () => {
    const { fn } = mockFetch([
      () => new Response("{}", { status: 429, headers: { "retry-after": "60" } }),
    ]);
    await assert.rejects(
      fetchPublicRepos({ username: "u", fetchImpl: fn }),
      (e: unknown) => e instanceof GithubSyncError && e.kind === "rate-limit" && e.resetAt !== null,
    );
  });

  test("retries 5xx then succeeds", async () => {
    const { fn, calls } = mockFetch([
      () => new Response("oops", { status: 502 }),
      () => new Response("oops", { status: 503 }),
      () => json([rawRepo("ok")]),
    ]);
    const out = await fetchPublicRepos({ username: "u", fetchImpl: fn, sleep: noSleep });
    assert.equal(out.status, "ok");
    assert.equal(calls.length, 3);
  });

  test("gives up after retries on network failure", async () => {
    const { fn, calls } = mockFetch([
      () => {
        throw new TypeError("fetch failed");
      },
    ]);
    await assert.rejects(
      fetchPublicRepos({ username: "u", fetchImpl: fn, sleep: noSleep, retries: 2 }),
      (e: unknown) => e instanceof GithubSyncError && e.kind === "network",
    );
    assert.equal(calls.length, 3);
  });

  test("404 / 401 are not retried", async () => {
    const { fn, calls } = mockFetch([() => new Response("{}", { status: 404 })]);
    await assert.rejects(
      fetchPublicRepos({ username: "nobody", fetchImpl: fn, sleep: noSleep }),
      (e: unknown) => e instanceof GithubSyncError && e.kind === "http" && e.status === 404,
    );
    assert.equal(calls.length, 1);
  });

  test("rejects non-array and non-JSON bodies", async () => {
    const a = mockFetch([() => json({ message: "hi" })]);
    await assert.rejects(
      fetchPublicRepos({ username: "u", fetchImpl: a.fn }),
      /unexpected response/,
    );
    const b = mockFetch([() => new Response("<html>", { status: 200 })]);
    await assert.rejects(fetchPublicRepos({ username: "u", fetchImpl: b.fn }), /not valid JSON/);
  });
});

describe("syncSnapshot (cache + fallback)", () => {
  const good = (): Snapshot => ({
    schemaVersion: 1,
    username: "Bala-saran",
    generatedAt: "2026-06-01T00:00:00.000Z",
    etag: 'W/"v1"',
    lastError: null,
    repos: [repo("alpha"), repo("beta")],
  });
  const now = () => new Date("2026-12-05T10:00:00.000Z");

  test("new data replaces the snapshot and stamps generatedAt", async () => {
    const { fn } = mockFetch([
      () => json([rawRepo("alpha"), rawRepo("gamma")], { headers: { etag: 'W/"v2"' } }),
    ]);
    const out = await syncSnapshot(good(), { username: "Bala-saran", fetchImpl: fn, now });
    assert.equal(out.result, "updated");
    assert.deepEqual(
      out.snapshot.repos.map((r) => r.name),
      ["alpha", "gamma"],
    );
    assert.equal(out.snapshot.generatedAt, "2026-12-05T10:00:00.000Z");
    assert.equal(out.snapshot.etag, 'W/"v2"');
  });

  test("304 keeps the previous snapshot untouched (no request cost, no churn)", async () => {
    const prev = good();
    const { fn, calls } = mockFetch([() => new Response(null, { status: 304 })]);
    const out = await syncSnapshot(prev, { username: "Bala-saran", fetchImpl: fn, now });
    assert.equal(out.result, "unchanged");
    assert.equal(out.snapshot, prev);
    assert.equal(calls[0].headers["If-None-Match"], 'W/"v1"');
  });

  test("identical data with a new etag is 'unchanged' and keeps generatedAt", async () => {
    const prev = good();
    const { fn } = mockFetch([
      () => json([rawRepo("alpha"), rawRepo("beta")], { headers: { etag: 'W/"v9"' } }),
    ]);
    const out = await syncSnapshot(
      { ...prev, repos: [repo("alpha"), repo("beta")] },
      { username: "Bala-saran", fetchImpl: fn, now },
    );
    assert.equal(out.result, "unchanged");
    assert.equal(out.snapshot.generatedAt, prev.generatedAt);
  });

  test("FAILURE preserves the last successful project data", async () => {
    const prev = good();
    const { fn } = mockFetch([
      () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
    ]);
    const out = await syncSnapshot(prev, {
      username: "Bala-saran",
      fetchImpl: fn,
      now,
      sleep: noSleep,
    });
    assert.equal(out.result, "failed");
    assert.deepEqual(out.snapshot.repos, prev.repos);
    assert.equal(out.snapshot.generatedAt, prev.generatedAt);
    assert.equal(out.snapshot.lastError?.kind, "rate-limit");
    assert.equal(out.error?.kind, "rate-limit");
  });

  test("network outage preserves data too", async () => {
    const prev = good();
    const { fn } = mockFetch([
      () => {
        throw new Error("ENOTFOUND");
      },
    ]);
    const out = await syncSnapshot(prev, {
      username: "Bala-saran",
      fetchImpl: fn,
      now,
      sleep: noSleep,
    });
    assert.equal(out.result, "failed");
    assert.equal(out.snapshot.repos.length, 2);
    assert.equal(out.snapshot.lastError?.kind, "network");
  });

  test("first-ever sync with no data: etag is not sent", async () => {
    const { fn, calls } = mockFetch([() => json([rawRepo("a")])]);
    const out = await syncSnapshot(emptySnapshot("Bala-saran"), {
      username: "Bala-saran",
      fetchImpl: fn,
      now,
    });
    assert.equal(out.result, "updated");
    assert.equal(calls[0].headers["If-None-Match"], undefined);
  });
});

describe("parseSnapshot (untrusted input)", () => {
  test("accepts a valid snapshot and drops malformed repos", () => {
    const s = parseSnapshot(
      {
        schemaVersion: 1,
        username: "Bala-saran",
        generatedAt: "2026-01-01T00:00:00Z",
        repos: [repo("ok"), { name: 1 }, null, "x"],
      },
      "Bala-saran",
    );
    assert.deepEqual(
      s.repos.map((r) => r.name),
      ["ok"],
    );
  });

  test("blank strings in stored data become null (so fallbacks apply)", () => {
    const s = parseSnapshot(
      {
        schemaVersion: 1,
        repos: [{ ...repo("b"), description: "  ", homepage: "", language: "" }],
      },
      "u",
    );
    assert.equal(s.repos[0].description, null);
    assert.equal(s.repos[0].homepage, null);
    assert.equal(s.repos[0].language, null);
  });

  test("wrong schema / garbage falls back to an empty snapshot", () => {
    assert.equal(parseSnapshot({ schemaVersion: 99, repos: [] }, "u").repos.length, 0);
    assert.equal(parseSnapshot(null, "u").generatedAt, null);
    assert.equal(parseSnapshot("nope", "u").repos.length, 0);
  });
});

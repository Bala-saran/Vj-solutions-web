import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ALL, categoryOptions, filterCards, formatDate, safeUrl, selectGithubProjects, slug, techOptions } from "../../src/lib/github/select";
import type { CuratedRef } from "../../src/lib/github/select";
import { parseSnapshot } from "../../src/lib/github/core";
import { githubConfig } from "../../src/data/github-config";
import { projects } from "../../src/data/site";
import { config, repo } from "./helpers";

const titles = (c: { title: string }[]) => c.map((x) => x.title);
const sel = (repos = [repo("a")], cfg = config(), curated: CuratedRef[] = []) => selectGithubProjects({ repos, curated, config: cfg });

describe("automatic filtering", () => {
  const repos = [repo("good"), repo("forked", { fork: true }), repo("old", { archived: true }), repo("blank", { empty: true }), repo("secret-sauce"), repo("Bala-saran")];
  test("excludes forks, archived, empty, configured and profile repos by default", () => {
    assert.deepEqual(titles(sel(repos, config({ exclude: ["Secret_Sauce"] }))), ["Good"]);
  });
  test("forks / archived switchable; empty always hidden", () => {
    const t = titles(sel(repos, config({ includeForks: true, includeArchived: true })));
    assert.deepEqual(t.sort(), ["Forked", "Good", "Old", "Secret Sauce"]);
  });
  test("maxAutoProjects keeps the most recently active", () => {
    const r = [repo("a", { pushedAt: "2026-01-01T00:00:00Z" }), repo("b", { pushedAt: "2026-03-01T00:00:00Z" }), repo("c", { pushedAt: "2026-02-01T00:00:00Z" })];
    assert.deepEqual(titles(sel(r, config({ maxAutoProjects: 2 }))), ["B", "C"]);
  });
  test("sorted by recent activity", () => {
    const r = [repo("old", { pushedAt: "2025-01-01T00:00:00Z" }), repo("new", { pushedAt: "2026-11-01T00:00:00Z" }), repo("mid", { pushedAt: "2026-05-01T00:00:00Z" })];
    assert.deepEqual(titles(sel(r)), ["New", "Mid", "Old"]);
  });
});

describe("curated projects are never duplicated or altered", () => {
  const curated: CuratedRef[] = [
    { slug: "resume-analyser", title: "Resume Analyser", link: "https://github.com/Bala-saran/resume-ai-pro" },
    { slug: "medistock-finder", title: "MediStock Finder" },
  ];
  test("repo already linked from a curated project is skipped (name differs from title)", () => {
    assert.deepEqual(titles(sel([repo("resume-ai-pro"), repo("other")], config(), curated)), ["Other"]);
  });
  test("link match is case/trailing-slash insensitive", () => {
    const c: CuratedRef[] = [{ slug: "x", title: "X", link: "https://github.com/bala-saran/RESUME-AI-PRO/" }];
    assert.deepEqual(titles(sel([repo("resume-ai-pro")], config(), c)), []);
  });
  test("repo named like a curated project (no link) is skipped", () => {
    assert.deepEqual(titles(sel([repo("medistock-finder"), repo("MediStock_Finder")], config(), curated)), []);
  });
  test("real curated data from src/data/site.ts is respected", () => {
    const names = projects.filter((p) => p.link).map((p) => p.link!.split("/").pop()!);
    assert.ok(names.length >= 3);
    assert.deepEqual(sel(names.map((n) => repo(n)), config(), projects), []);
  });
});

describe("featured & manual settings", () => {
  test("pinned first by order; custom text/demo/title win over GitHub", () => {
    const cfg = config({ featured: [{ repo: "beta", order: 1, description: "My words", demo: "beta.vercel.app", title: "Beta Pro" }, { repo: "alpha", order: 2 }] });
    const cards = sel([repo("zeta", { pushedAt: "2026-12-01T00:00:00Z" }), repo("alpha", { pushedAt: "2020-01-01T00:00:00Z" }), repo("beta", { description: "GitHub text", pushedAt: "2020-01-01T00:00:00Z" })], cfg);
    assert.deepEqual(titles(cards), ["Beta Pro", "Alpha", "Zeta"]);
    assert.equal(cards[0].description, "My words");
    assert.equal(cards[0].demo, "https://beta.vercel.app/");
  });
  test("sync can't overwrite manual settings but live stats refresh", () => {
    const cfg = config({ featured: [{ repo: "beta", description: "Pinned copy" }] });
    const a = sel([repo("beta", { description: "v1" })], cfg)[0], b = sel([repo("beta", { description: "v2", stars: 9 })], cfg)[0];
    assert.equal(a.description, "Pinned copy"); assert.equal(b.description, "Pinned copy"); assert.equal(b.stars, 9);
  });
  test("featuring a fork/archived repo opts in; exclude beats featured", () => {
    assert.deepEqual(titles(sel([repo("k", { fork: true, archived: true })], config({ featured: [{ repo: "k" }] }))), ["K"]);
    assert.equal(sel([repo("x")], config({ featured: [{ repo: "x" }], exclude: ["x"] })).length, 0);
  });
  test("featuring a repo that doesn't exist is harmless", () => assert.equal(sel([], config({ featured: [{ repo: "ghost" }] })).length, 0));
});

describe("cards", () => {
  test("missing description gets fallback text", () => {
    const [c] = sel([repo("n", { description: null, language: "Java" })]);
    assert.equal(c.fallback, true); assert.match(c.description, /Java project/);
    assert.ok(sel([repo("m", { description: null, language: null })])[0].description.length > 10);
  });
  test("homepage -> demo only when valid and different from the repo URL", () => {
    const by = Object.fromEntries(sel([repo("a", { homepage: "example.com" }), repo("b", { homepage: "javascript:alert(1)" }), repo("c", { homepage: "https://github.com/Bala-saran/c" }), repo("d", { homepage: "not a url" })]).map((c) => [c.title, c.demo]));
    assert.deepEqual(by, { A: "https://example.com/", B: null, C: null, D: null });
  });
  test("repos with a broken URL are skipped; every link is https", () => {
    const cards = sel([repo("ok"), repo("bad", { url: "javascript:void(0)" })]);
    assert.deepEqual(titles(cards), ["Ok"]);
    for (const c of cards) assert.match(c.repo, /^https:\/\//);
  });
  test("category from topics then language; tech chips prettified, hidden topics dropped, deduped", () => {
    const by = Object.fromEntries(sel([repo("ml", { topics: ["machine-learning"], language: "Python" }), repo("web", { language: "HTML" }), repo("misc", { language: "Rust" })]).map((c) => [c.title, c.category]));
    assert.deepEqual(by, { Ml: "AI / ML", Web: "Web", Misc: "Other" });
    assert.deepEqual(sel([repo("t", { language: "Java", topics: ["spring-boot", "hacktoberfest", "java", "mongodb"] })])[0].tech, ["Java", "Spring Boot", "MongoDB"]);
  });
});

describe("filters", () => {
  const cards = sel([
    repo("ml1", { topics: ["machine-learning", "python"], language: "Python", pushedAt: "2026-03-01T00:00:00Z" }),
    repo("web1", { language: "HTML", topics: ["react"], pushedAt: "2026-02-01T00:00:00Z" }),
    repo("api1", { language: "Java", topics: ["react"], pushedAt: "2026-01-01T00:00:00Z" }),
  ]);
  test("category options list only what exists", () => assert.deepEqual(categoryOptions(cards), [ALL, "AI / ML", "Web"]));
  test("category, technology and combined filters", () => {
    assert.deepEqual(titles(filterCards(cards, "AI / ML", ALL)), ["Ml1"]);
    assert.equal(filterCards(cards, ALL, "react").length, 2);
    assert.deepEqual(titles(filterCards(cards, "Web", "React")), ["Web1", "Api1"]);
    assert.equal(filterCards(cards, "AI / ML", "React").length, 0);
  });
  test("technology options scoped to the category, most common first", () => {
    assert.equal(techOptions(cards, ALL)[1], "React");
    const ml = techOptions(cards, "AI / ML"); assert.ok(!ml.includes("React") && ml.includes("Python"));
  });
});

describe("helpers", () => {
  test("slug / safeUrl / formatDate", () => {
    assert.equal(slug("MediStock_Finder-2"), "medistockfinder2");
    assert.equal(safeUrl("a.dev"), "https://a.dev/"); assert.equal(safeUrl("ftp://a.dev"), null); assert.equal(safeUrl("data:text/html,hi"), null); assert.equal(safeUrl(null), null);
    assert.equal(formatDate("2026-12-05T23:59:59Z"), "5 Dec 2026"); assert.equal(formatDate("x"), null);
  });
});

describe("shipped config and data", () => {
  const root = resolve(__dirname, "../..");
  test("featured entries unique; demo URLs valid", () => {
    const k = githubConfig.featured.map((f) => slug(f.repo));
    assert.equal(new Set(k).size, k.length);
    for (const f of githubConfig.featured) if (f.demo) assert.ok(safeUrl(f.demo));
  });
  test("the 4 curated projects are intact", () => {
    assert.deepEqual(projects.map((p) => p.slug), ["resume-analyser", "employee-attrition-analysis", "audio-denoiser", "medistock-finder"]);
  });
  test("shipped snapshot parses and yields only https cards", () => {
    const f = resolve(root, "public/data/github-projects.json"); assert.ok(existsSync(f));
    const s = parseSnapshot(JSON.parse(readFileSync(f, "utf8")), githubConfig.username);
    assert.equal(s.username, githubConfig.username);
    for (const c of selectGithubProjects({ repos: s.repos, curated: projects, config: githubConfig })) assert.match(c.repo, /^https:\/\//);
  });
});

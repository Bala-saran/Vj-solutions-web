/** Turns the synced snapshot + config into the cards of "More from GitHub". Pure functions. */
import type {GithubRepo} from "./core";
import type {GithubConfig} from "@/data/github-config";

export type GithubCard = {
  id: string; title: string; description: string; fallback: boolean; category: string;
  tech: string[]; language: string | null; stars: number; forks: number;
  pushedAt: string; repo: string; demo: string | null; order: number | null;
};
export type CuratedRef = {slug: string; title: string; link?: string};

export const ALL = "All";
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** http(s) only; bare "example.com" gets https://; anything else -> null (never render a broken link). */
export function safeUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  let v = input.trim();
  if (!v || /\s/.test(v)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) { if (!/^[^/]+\.[a-z]{2,}([/:?#]|$)/i.test(v)) return null; v = `https://${v}`; }
  try { const u = new URL(v); if (u.protocol !== "https:" && u.protocol !== "http:") return null; if (!u.hostname.includes(".")) return null; return u.toString(); } catch { return null; }
}

const LABELS: Record<string, string> = {ai:"AI",ml:"ML",nlp:"NLP",llm:"LLM",nodejs:"Node.js",reactjs:"React",react:"React",nextjs:"Next.js",expressjs:"Express","spring-boot":"Spring Boot",springboot:"Spring Boot",mongodb:"MongoDB",mysql:"MySQL",javascript:"JavaScript",typescript:"TypeScript",tailwindcss:"Tailwind CSS","machine-learning":"Machine Learning","deep-learning":"Deep Learning","rest-api":"REST API",pwa:"PWA",html:"HTML",css:"CSS",mern:"MERN Stack",fullstack:"Full Stack","full-stack":"Full Stack"};
export function techLabel(topic: string, over: Record<string, string> = {}) {
  const k = topic.toLowerCase();
  return over[k] ?? LABELS[k] ?? k.split("-").filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
}
export const prettify = (n: string) => n.replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim().replace(/\b([a-z])/g, m => m.toUpperCase());
export function dedupe(items: string[]) { const seen = new Set<string>(); return items.filter(i => { const k = slug(i); if (!k || seen.has(k)) return false; seen.add(k); return true; }); }

export function isExcluded(name: string, cfg: GithubConfig) {
  const k = slug(name);
  return k === slug(cfg.username) /* profile README repo */ || cfg.exclude.some(e => slug(e) === k);
}
export function category(r: GithubRepo, cfg: GithubConfig) {
  const topics = r.topics.map(t => t.toLowerCase());
  for (const rule of cfg.categoryRules) {
    if (rule.topics?.some(t => topics.includes(t.toLowerCase()))) return rule.category;
    if (r.language && rule.languages?.some(l => l.toLowerCase() === r.language!.toLowerCase())) return rule.category;
  }
  return cfg.defaultCategory;
}
export function formatDate(iso: string | null) {
  if (!iso) return null; const d = new Date(iso); if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", year: "numeric", timeZone: "UTC"}).format(d);
}
const recent = (a: GithubCard, b: GithubCard) => (Date.parse(b.pushedAt) || 0) - (Date.parse(a.pushedAt) || 0);

/** Repos already shown as curated creations are skipped: matched by their `link` URL, or by name. */
export function isCurated(r: GithubRepo, curated: CuratedRef[]) {
  const url = r.url.toLowerCase().replace(/\/+$/, "");
  return curated.some(c => (c.link && c.link.toLowerCase().replace(/\/+$/, "") === url) || slug(c.title) === slug(r.name) || slug(c.slug) === slug(r.name));
}

export function selectGithubProjects(input: {repos: GithubRepo[]; curated: CuratedRef[]; config: GithubConfig}): GithubCard[] {
  const {repos, curated, config} = input;
  const feat = new Map(config.featured.map((f, i) => [slug(f.repo), {f, i}] as const));
  const pinned: GithubCard[] = [], auto: GithubCard[] = [];
  for (const r of repos) {
    const key = slug(r.name), hit = feat.get(key), o = hit?.f;
    if (isExcluded(r.name, config) || isCurated(r, curated)) continue;
    if (!hit && (r.empty || (r.fork && !config.includeForks) || (r.archived && !config.includeArchived))) continue;
    const url = safeUrl(r.url); if (!url) continue;
    const demo = safeUrl(o?.demo) ?? safeUrl(r.homepage);
    const language = r.language;
    const card: GithubCard = {
      id: key, title: o?.title ?? prettify(r.name),
      description: o?.description ?? r.description ?? (language ? `A ${language} project on GitHub. A detailed description is coming soon.` : "A project on GitHub. A detailed description is coming soon."),
      fallback: !(o?.description ?? r.description),
      category: o?.category ?? category(r, config),
      tech: dedupe([...(o?.tech ?? []), ...(language ? [language] : []), ...r.topics.filter(t => !config.hiddenTopics.includes(t.toLowerCase())).map(t => techLabel(t, config.techLabels)).slice(0, 5)]),
      language, stars: r.stars, forks: r.forks, pushedAt: r.pushedAt, repo: url,
      demo: demo && demo !== url ? demo : null, order: hit ? (o!.order ?? 100 + hit.i) : null,
    };
    (hit ? pinned : auto).push(card);
  }
  pinned.sort((a, b) => (a.order! - b.order!) || recent(a, b));
  auto.sort(recent);
  return [...pinned, ...auto.slice(0, Math.max(0, config.maxAutoProjects))];
}

export function categoryOptions(cards: GithubCard[]) {
  const present = [...new Set(cards.map(c => c.category))].sort((a, b) => a.localeCompare(b));
  return [ALL, ...present];
}
export function techOptions(cards: GithubCard[], cat: string, limit = 10) {
  const m = new Map<string, {label: string; n: number}>();
  for (const c of cards) { if (cat !== ALL && c.category !== cat) continue; for (const t of c.tech) { const k = slug(t), cur = m.get(k); if (cur) cur.n++; else m.set(k, {label: t, n: 1}); } }
  return [ALL, ...[...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, limit).map(v => v.label)];
}
export const filterCards = (cards: GithubCard[], cat: string, tech: string) =>
  cards.filter(c => (cat === ALL || c.category === cat) && (tech === ALL || c.tech.some(t => slug(t) === slug(tech))));

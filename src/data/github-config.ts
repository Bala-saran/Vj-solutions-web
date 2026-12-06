/**
 * GITHUB PROJECTS CONFIG — controls the "More from GitHub" block on /projects.
 *
 * The four curated creations in src/data/site.ts are never changed by the sync.
 * The sync (public/data/github-projects.json, refreshed every 6 hours by
 * .github/workflows/deploy.yml) never touches this file either.
 *
 * Recipes
 *  - Pin a repo with your own text:   featured: [{repo:"my-repo", order:1, description:"…", demo:"https://…"}]
 *  - Hide a repo:                     exclude: ["old-experiment"]
 *  - Show forks / archived repos:     includeForks / includeArchived
 *    (a repo listed in `featured` is shown even if it is a fork or archived)
 */
export type Featured = {
  repo: string;            // exact GitHub repo name
  order?: number;          // lower = earlier; featured repos sit above automatic ones
  title?: string;
  description?: string;
  category?: string;
  demo?: string;
  tech?: string[];
};
export type CategoryRule = {category: string; topics?: string[]; languages?: string[]};
export type GithubConfig = {
  username: string;
  includeForks: boolean;
  includeArchived: boolean;
  exclude: string[];
  maxAutoProjects: number;
  featured: Featured[];
  categoryRules: CategoryRule[];
  defaultCategory: string;
  techLabels: Record<string, string>;
  hiddenTopics: string[];
};
export const githubConfig: GithubConfig = {
  username: "Bala-saran",
  includeForks: false,
  includeArchived: false,
  exclude: [],
  maxAutoProjects: 30,
  featured: [],
  categoryRules: [
    {category: "AI / ML", topics: ["ai", "ml", "machine-learning", "deep-learning", "nlp", "llm", "computer-vision", "data-science", "generative-ai", "tensorflow", "pytorch"], languages: ["Jupyter Notebook"]},
    {category: "Mobile", topics: ["android", "flutter", "react-native", "kotlin"], languages: ["Kotlin", "Dart", "Swift"]},
    {category: "Web", topics: ["fullstack", "full-stack", "mern", "backend", "frontend", "website", "portfolio", "spring-boot", "nodejs", "react", "nextjs", "rest-api"], languages: ["HTML", "CSS", "SCSS", "JavaScript", "TypeScript", "PHP", "Java"]},
  ],
  defaultCategory: "Other",
  techLabels: {},
  hiddenTopics: ["hacktoberfest", "github-config", "vercel", "netlify"],
};

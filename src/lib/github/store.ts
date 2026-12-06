import {readFileSync} from "fs";import {join} from "path";
import {emptySnapshot,parseSnapshot} from "./core";import type {Snapshot} from "./core";
import {githubConfig} from "@/data/github-config";import {projects} from "@/data/site";
import {selectGithubProjects} from "./select";import type {GithubCard} from "./select";
/** Build-time read of the snapshot written by scripts/fetch-github-projects.ts. A missing/corrupt file just means "no repos yet". */
export function loadGithubSnapshot(): Snapshot {
  try { return parseSnapshot(JSON.parse(readFileSync(join(process.cwd(), "public/data/github-projects.json"), "utf8")), githubConfig.username); }
  catch { return emptySnapshot(githubConfig.username); }
}
export function loadGithubCards(): {cards: GithubCard[]; updated: string | null} {
  const s = loadGithubSnapshot();
  return {cards: selectGithubProjects({repos: s.repos, curated: projects, config: githubConfig}), updated: s.generatedAt};
}

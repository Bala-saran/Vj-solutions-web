/**
 * Sync public GitHub repos into public/data/github-projects.json (run by the 6-hourly workflow).
 * ETag => unchanged data costs nothing and rewrites nothing. On ANY failure the last good file is kept
 * and the process exits 0 (exit 1 only when there has never been a successful sync).
 */
import {readFileSync,writeFileSync,existsSync} from "fs";
import {emptySnapshot,parseSnapshot,syncSnapshot} from "../src/lib/github/core";
import {githubConfig} from "../src/data/github-config";
const F="public/data/github-projects.json",u=githubConfig.username;
let prev=emptySnapshot(u);
try{if(existsSync(F)){const p=parseSnapshot(JSON.parse(readFileSync(F,"utf8")),u);if(p.username.toLowerCase()===u.toLowerCase())prev=p}}catch{}
syncSnapshot(prev,{username:u,token:process.env.GITHUB_TOKEN||undefined}).then(o=>{
  if(o.result==="updated"){writeFileSync(F,JSON.stringify(o.snapshot,null,1)+"\n");console.log(`github: synced ${o.snapshot.repos.length} public repos for ${u}`)}
  else if(o.result==="unchanged")console.log(`github: no changes (${prev.repos.length} repos)`);
  else{const e=o.error!;console.log(`::warning title=GitHub sync failed (${e.kind})::${e.message}`);console.log(`github: sync failed (${e.kind}); kept last good data (${prev.repos.length} repos).`);process.exit(prev.generatedAt?0:1)}
});

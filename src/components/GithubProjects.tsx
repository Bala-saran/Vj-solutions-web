"use client";
import {useMemo,useState} from "react";
import {ALL,categoryOptions,filterCards,formatDate,techOptions} from "@/lib/github/select";import type {GithubCard} from "@/lib/github/select";
const PAGE=6;
const chip=(on:boolean)=>`border px-3 py-1.5 text-xs transition ${on?"border-white bg-white text-black":"border-[var(--line)] text-[var(--mute)] hover:text-white"}`;
/** Build-time data only (no browser API calls): the 6-hourly workflow updates the JSON and the site rebuilds. */
export default function GithubProjects({cards,updated}:{cards:GithubCard[];updated:string|null}){
const[cat,setCat]=useState(ALL),[tech,setTech]=useState(ALL),[n,setN]=useState(PAGE);
const cats=useMemo(()=>categoryOptions(cards),[cards]);
const techs=useMemo(()=>techOptions(cards,cat),[cards,cat]);
const t=techs.includes(tech)?tech:ALL;
const list=useMemo(()=>filterCards(cards,cat,t),[cards,cat,t]);
const shown=list.slice(0,n),more=list.length-shown.length,when=formatDate(updated);
const reset=()=>{setCat(ALL);setTech(ALL);setN(PAGE)};
return(<section id="github" aria-labelledby="github-h" className="row scroll-mt-24 py-16">
<p className="eyebrow mb-4">More from GitHub</p>
<h2 id="github-h" className="h2 max-w-xl">Everything else I have built in public.</h2>
<p className="mt-4 max-w-xl text-[var(--mute)]">Public repositories, listed automatically and refreshed every 6 hours. These are working repositories, not written-up case studies.</p>
{cards.length===0?<p role="status" className="mt-8 border border-[var(--line)] p-4 text-sm text-[var(--mute)]">No public repositories have been synced yet. The scheduled sync fills this list; the four creations above are always shown.</p>:<>
<div className="mt-8 flex flex-wrap gap-2" role="group" aria-label="Filter repositories by category">{cats.map(x=><button key={x} type="button" aria-pressed={cat===x} onClick={()=>{setCat(x);setTech(ALL);setN(PAGE)}} className={chip(cat===x)}>{x}</button>)}</div>
{techs.length>2&&<div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Filter repositories by technology"><span className="eyebrow mr-1" aria-hidden>Tech</span>{techs.map(x=><button key={x} type="button" aria-pressed={t===x} onClick={()=>{setTech(x);setN(PAGE)}} className={chip(t===x)}>{x}</button>)}</div>}
<p role="status" aria-live="polite" className="mt-6 text-xs text-[var(--mute)]">Showing {shown.length} of {list.length} repositor{list.length===1?"y":"ies"}{when?` · synced ${when}`:""}</p>
{list.length===0?<div className="mt-4 border border-dashed border-[var(--line)] p-6 text-sm text-[var(--mute)]">No repositories match these filters. <button type="button" onClick={reset} className="ml-2 border-b border-white text-white">Clear filters</button></div>:
<ul className="mt-2">{shown.map(c=>{const d=formatDate(c.pushedAt);return(<li key={c.id} className="row py-5">
<p className="eyebrow">{c.category}{c.language?` · ${c.language}`:""}</p>
<h3 className="mt-2 text-xl font-semibold">{c.title}</h3>
<p className={`mt-2 text-sm text-[var(--mute)] ${c.fallback?"italic":""}`}>{c.description}</p>
{c.tech.length>0&&<p className="mt-3 text-sm">{c.tech.join(" · ")}</p>}
<div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tracking-widest">
<a href={c.repo} target="_blank" rel="noopener noreferrer" className="border-b border-white pb-1">SOURCE ↗<span className="sr-only"> code for {c.title} on GitHub (opens in a new tab)</span></a>
{c.demo&&<a href={c.demo} target="_blank" rel="noopener noreferrer" className="border-b border-white pb-1">LIVE DEMO ↗<span className="sr-only"> for {c.title} (opens in a new tab)</span></a>}
{c.stars>0&&<span className="text-[var(--mute)]" title={`${c.stars} stars`}>★ {c.stars}<span className="sr-only"> stars</span></span>}
{c.forks>0&&<span className="text-[var(--mute)]" title={`${c.forks} forks`}>⑂ {c.forks}<span className="sr-only"> forks</span></span>}
{d&&<time dateTime={c.pushedAt} className="text-[var(--mute)] tracking-normal">Updated {d}</time>}
</div></li>)})}</ul>}
{more>0&&<button type="button" onClick={()=>setN(v=>v+PAGE)} className="btn mt-8">SHOW MORE ({more})</button>}
</>}</section>)}

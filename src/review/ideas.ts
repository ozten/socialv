// The ideas page: every idea waiting for the owner, side by side, each with
// its own decision. What is being worked on and what is archived is below.

import { connect } from "../board/connect.ts";
import { STUDIO } from "../channels.ts";
import type { Config } from "../config.ts";
import { currentKey, ideaGates, ideasPath, PHASE_NAMES, reviewable, type IdeaGate } from "../ideas/desk.ts";
import { verdict } from "../ideas/panel.ts";
import { loadIdeas, versionName, type LoadedIdea } from "../ideas/store.ts";
import { PHASES, type PanelResult } from "../schemas/idea.ts";
import { encodePath, escapeHtml, STYLE } from "./html.ts";

export interface IdeasView {
  run: string;
  ideas: { loaded: LoadedIdea; gate: IdeaGate | null }[];
  problems: string[];
  /** Why the board could not be read. Nothing can be decided then. */
  boardError: string | null;
}

export async function loadIdeasView(config: Config, run: string): Promise<IdeasView> {
  const { ideas, problems } = await loadIdeas(config, run);
  let gates = new Map<string, IdeaGate>();
  let boardError: string | null = null;
  const wanted = new Set(ideas.filter(reviewable).map(currentKey));
  if (wanted.size > 0) {
    try {
      gates = await ideaGates(config, connect(config, STUDIO), run, wanted);
    } catch (error) {
      boardError = error instanceof Error ? error.message : String(error);
    }
  }
  return { run, problems, boardError, ideas: ideas.map((loaded) => ({ loaded, gate: gates.get(currentKey(loaded)) ?? null })) };
}

type Shown = IdeasView["ideas"][number];

/** The owner can decide this now. */
export const waiting = ({ loaded, gate }: Shown) => reviewable(loaded) && gate !== null && gate.packet !== null && gate.decision === null;

const ORIGIN = { scratch: "From scratch", yours: "Your idea", push: "Your idea, pushed further", clone: "From a video" } as const;

const IDEAS_STYLE = `
main { max-width: 84rem; }
h1 { font-size: 1.75rem; }
main > h2 { font-size: 1.25rem; margin: 2rem 0 .75rem; }
button { font: inherit; padding: .6rem 1rem; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--bg); font-weight: 600; }
textarea { font: inherit; width: 100%; min-height: 4.5rem; padding: .5rem; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden] { display: none !important; }
.ideas { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr)); gap: 1rem; align-items: start; }
.idea { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; max-width: 30rem; }
.idea > .lead, .idea > .lead video, .idea > .lead img { display: block; width: 100%; margin: 0; border-radius: 0; }
.idea > .lead img { aspect-ratio: 4 / 5; object-fit: cover; }
.idea .in { padding: 1rem; }
.idea h3 { margin: 0; font-size: 1.25rem; line-height: 1.25; overflow-wrap: anywhere; }
.logline { font-size: 1.05rem; }
.note { margin: .75rem 0; }
.note strong { display: block; font-size: .9rem; }
.act { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; align-items: center; }
.act .why { flex: 1 1 100%; }
.act [role=status] { flex: 1 1 100%; }
.act [role=status]:empty { display: none; }
details { margin: .5rem 0; }
summary { cursor: pointer; }
.beats { padding-left: 1.25rem; }
.beats img { width: 8rem; }
.critic { border-top: 1px solid var(--line); padding: .5rem 0; }
.critic p { margin: .25rem 0; }
.list { list-style: none; padding: 0; }
.list li { padding: .5rem 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
`;

const e = escapeHtml;

function fileHref(run: string, idea: string, file: string): string {
  return e(`/runs/${encodePath(`${run}/ideas/${idea}/${file}`)}`);
}

function critic(r: PanelResult): string {
  const who = `${r.seat.id}: ${r.seat.model}${r.seat.temperature === null ? "" : `, temperature ${r.seat.temperature}`}`;
  const c = r.critique;
  if (!c) return `<div class="critic"><strong>${e(who)}</strong><p class="warn">No answer: ${e(r.error ?? "unknown")}</p></div>`;
  const scores = Object.entries(c.scores).map(([k, v]) => `${k} ${v}`).join(", ");
  return `<div class="critic"><strong>${e(who)}</strong>
<p class="muted">${c.keep_watching ? "Would keep watching" : "Would swipe away"}. ${e(scores)}${r.prefers_new === null ? "" : `. Prefers ${r.prefers_new ? "this" : "the last"} version`}</p>
<p>Best: ${e(c.best)}</p><p>Doubt: ${e(c.doubt)}</p><p>Try: ${e(c.change)}</p></div>`;
}

function panelHtml(l: LoadedIdea): string {
  if (!l.panel) return `<p class="muted">The critics have not looked at this version.</p>`;
  const v = verdict(l.panel);
  const missing = v.seats - v.answered;
  const said = [
    `${v.keepWatching} of ${v.answered} critics would keep watching`,
    v.better ? `${v.better.yes} of ${v.better.of} prefer it to the last version` : null,
    missing ? `${missing} did not answer` : null,
  ].filter(Boolean);
  return `<p class="note"><strong>Critics</strong>${e(said.join(". "))}.${l.panelStale ? ` <span class="warn">The text changed after they read it.</span>` : ""}</p>
${v.harshest ? `<p class="note"><strong>Biggest doubt (${e(v.harshest.seat.id)})</strong>${e(v.harshest.critique!.doubt)}</p>` : ""}
<details><summary>What each critic said</summary>${l.panel.results.map(critic).join("\n")}</details>`;
}

function card(run: string, shown: Shown): string {
  const { loaded: l, gate } = shown;
  const { idea } = l;
  const v = l.version!;
  const href = (file: string) => fileHref(run, idea.id, file);
  const lead = v.video
    ? `<div class="lead"><video controls playsinline preload="metadata" src="${href(v.video)}#t=0.1" aria-label="${e(idea.title)}, rough cut"></video></div>`
    : v.picture
      ? `<a class="lead" href="${href(v.picture)}" target="_blank" rel="noopener"><img src="${href(v.picture)}" alt="${e(idea.title)}"></a>`
      : "";
  const beats = v.beats
    .map((b) => `<li><strong>${e(b.name)}</strong> ${e(b.see)}${b.hear ? `<br><span class="muted">${e(b.hear)}</span>` : ""}${b.picture ? `<img loading="lazy" src="${href(b.picture)}" alt="${e(b.name)}">` : ""}</li>`)
    .join("\n");
  const act = waiting(shown)
    ? `<div class="act" data-gate="${e(gate!.id)}" data-packet="${e(gate!.packet!.id)}">
<div class="why" hidden><textarea></textarea></div>
<button type="button" class="primary" data-kind="greenlight">Greenlight</button>
<button type="button" data-kind="again" data-ask="What should the next round do?" data-need>Another round</button>
<button type="button" data-kind="archive" data-ask="Why? You can leave this empty.">Archive</button>
<button type="button" data-cancel hidden>Cancel</button>
<span role="status"></span>
</div>`
    : `<p class="muted">${gate?.decision ? "Your decision is recorded." : "Opening the review…"}</p>`;
  return `<article class="idea" aria-labelledby="idea-${e(idea.id)}">
${lead}
<div class="in">
<p class="muted">${e(ORIGIN[idea.origin.kind])}${idea.round > 1 ? ` · round ${idea.round}` : ""}</p>
<h3 id="idea-${e(idea.id)}">${e(idea.title)}</h3>
<p class="logline">${e(v.logline)}</p>
${v.changed ? `<p class="note"><strong>What changed</strong>${e(v.changed)}</p>` : ""}
${v.dropped.length ? `<p class="note"><strong>Left out of your idea</strong>${e(v.dropped.join("; "))}</p>` : ""}
${panelHtml(l)}
<details><summary>The idea in full</summary><p class="text">${e(v.text)}</p>${beats ? `<ol class="beats">${beats}</ol>` : ""}</details>
${act}
</div>
</article>`;
}

/** Everything from a file, a model or the board is escaped. */
export function ideasHtml(view: IdeasView): string {
  const { run } = view;
  const of = (status: string) => view.ideas.filter((s) => s.loaded.idea.status === status);
  const active = of("active");
  const toReview = active.filter((s) => reviewable(s.loaded));
  const working = active.filter((s) => !reviewable(s.loaded));
  const list = (items: string[]) => `<ul class="list">${items.map((i) => `<li>${i}</li>`).join("\n")}</ul>`;
  const name = ({ loaded: { idea } }: Shown) => `<strong>${e(idea.title)}</strong>`;

  const sections = PHASES.map((phase) => {
    const here = toReview.filter((s) => s.loaded.idea.phase === phase);
    if (here.length === 0) return "";
    return `<h2>${e(PHASE_NAMES[phase])} <span class="muted">phase ${PHASES.indexOf(phase) + 1} of ${PHASES.length}</span></h2>
<div class="ideas">${here.map((s) => card(run, s)).join("\n")}</div>`;
  }).join("\n");

  const archived = of("archived").map((s) => {
    const last = s.loaded.idea.decisions.at(-1);
    const { idea } = s.loaded;
    const link = fileHref(run, idea.id, `${versionName(idea)}.json`);
    return `${name(s)} <span class="muted">stopped at ${e(PHASE_NAMES[idea.phase].toLowerCase())}, round ${idea.round}</span>${last?.note ? `<br>${e(last.note)}` : ""}<br><a href="${link}">Last version</a>`;
  });

  const body = `<main>
<p class="muted"><a href="/">Waiting for you</a> · <a href="/runs/${encodeURIComponent(run)}/">${e(run)}</a></p>
<h1>Ideas</h1>
${view.boardError ? `<p class="warn">Cannot reach the board, so nothing can be decided now: ${e(view.boardError)}</p>` : ""}
${view.problems.map((p) => `<p class="warn">${e(p)}</p>`).join("\n")}
${sections || `<p>Nothing to review.</p>`}
${of("ready").length ? `<h2>Ready for video</h2>${list(of("ready").map(name))}` : ""}
${
  working.length
    ? `<h2>Being worked on</h2>${list(
        working.map((s) => {
          const { idea, problem } = s.loaded;
          const note = idea.decisions.at(-1)?.note;
          return `${name(s)} <span class="muted">${e(PHASE_NAMES[idea.phase])}, round ${idea.round}</span>${note ? `<br>Your note: ${e(note)}` : ""}${problem ? `<br><span class="warn">${e(problem)}</span>` : ""}`;
        }),
      )}`
    : ""
}
${archived.length ? `<details><summary>Archive (${archived.length})</summary>${list(archived)}</details>` : ""}
</main>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Ideas: ${e(run)} · socialv</title>
<style>${STYLE}${IDEAS_STYLE}</style>
</head>
<body data-run="${e(run)}">
${body}
<script src="/app/ideas.js"></script>
</body>
</html>
`;
}

/** The home page's tile for a run's ideas, or nothing when none is waiting. */
export function ideasTile(view: IdeasView): string {
  const ready = view.ideas.filter(waiting);
  if (ready.length === 0) return "";
  const first = ready.find((s) => s.loaded.version!.picture);
  const picture = first ? `<img src="${fileHref(view.run, first.loaded.idea.id, first.loaded.version!.picture!)}" alt="">` : "";
  return `<div class="inbox"><a href="${e(ideasPath(view.run))}">${picture}<span><strong>Review ${ready.length} idea${ready.length === 1 ? "" : "s"}</strong><span class="muted">${e(view.run)}</span></span></a></div>`;
}

/** The page's script. A decision changes only its own card, so notes being written in others are safe. */
export const IDEAS_JS = String.raw`"use strict";
(() => {
  const api = "/api/ideas/" + encodeURIComponent(document.body.dataset.run) + "/";
  const DONE = { greenlight: "Greenlit. It goes on to the next phase.", again: "Sent back for another round.", archive: "Archived." };
  for (const act of document.querySelectorAll(".act")) {
    const why = act.querySelector(".why"), text = why.querySelector("textarea"), status = act.querySelector("[role=status]");
    const cancel = act.querySelector("[data-cancel]"), buttons = [...act.querySelectorAll("button[data-kind]")];
    let asking = null;
    const ask = (button) => {
      asking = button;
      why.hidden = cancel.hidden = !button;
      for (const b of buttons) b.hidden = Boolean(button) && b !== button;
      if (button) { text.placeholder = button.dataset.ask; text.setAttribute("aria-label", button.dataset.ask); text.focus(); }
      status.textContent = "";
    };
    cancel.addEventListener("click", () => ask(null));
    for (const button of buttons) button.addEventListener("click", async () => {
      if (button.dataset.ask && asking !== button) return ask(button);
      const note = asking ? text.value.trim() : "";
      if ("need" in button.dataset && !note) { status.textContent = "Write a few words first."; return; }
      for (const b of [...buttons, cancel]) b.disabled = true;
      status.textContent = "Sending…";
      try {
        const res = await fetch(api + encodeURIComponent(act.dataset.gate) + "/decision", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packet: act.dataset.packet, kind: button.dataset.kind, note }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || "the server answered " + res.status);
        why.hidden = cancel.hidden = true;
        for (const b of buttons) b.hidden = true;
        status.textContent = DONE[button.dataset.kind];
      } catch (error) {
        for (const b of [...buttons, cancel]) b.disabled = false;
        status.textContent = "Not sent: " + error.message;
      }
    });
  }
})();
`;

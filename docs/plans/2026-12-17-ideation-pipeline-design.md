# Ideation and video direction: design

**Date:** 2026-12-17 · **Status:** agreed with the owner; first slice being built

Ideas should gain depth and visual interest before any video is paid for. For
the tire ad the middle of the pipeline was run by hand in one pass: three
scripts, one round of reviews, a final. The reviews fixed faults (claims,
realism). Nobody's job was to make the idea more interesting.

## Three ways in, one idea card

| Start | `origin.kind` | What happens |
|---|---|---|
| Clone a video | `clone` | Keeps the reference's hook, pacing and structure, with a new subject. The analysis half is already coded |
| The owner's idea | `yours`, `push` | The owner's version stays in their words (`yours`), beside versions that push it further (`push`). Anything of theirs that was dropped is listed on the card |
| From scratch | `scratch` | About eight pitches that differ in story, not wording, cut to three |

A batch can mix them. Every idea goes through the same phases.

## Phases

`pitch` → `story` (why we care) → `place` (what only this place offers) →
`visual` (the one visual idea that carries the video) → `storyboard` → then a
render plan, with the spend approval that exists today.

Inside a phase, agents draft, the panel criticises, agents redraft. A new
version is kept only if the panel prefers it to the last one. The owner reviews
at the end of every phase.

## The owner's decisions

Each idea is decided on its own, so several can be greenlit and none waits for
another.

| Button | On the board | Effect |
|---|---|---|
| Greenlight | `approve` | Next phase, round 1 |
| Another round | `revise: <note>` | Same phase, next round, with the note |
| Archive | `reject: <reason>` | Stops. Drafts, pictures, reviews and the reason are kept |

The archive is a list for now. Later features can build on what it keeps.

## The panel

Judging is a core part of the workflow. Multimodal critics see the words and
the pictures. Diversity comes from three things that vary by seat: provider and
model, temperature, and lens (viewer, story editor, cinematographer, sceptic,
producer).

- Each critic answers alone: would they keep watching, scores from 1 to 5, the
  best thing, the biggest doubt, one change to try, and, when there is an
  earlier version, which of the two they prefer. The two are shown as A and B
  without saying which is newer, and the order alternates by seat.
- Disagreement is information. The card shows the split and the harshest
  critic's doubt, not just an average.
- Critics advise. They never archive or greenlight, and never spend.
- The owner's decisions are kept in `idea.json` beside the panel files, so we
  can measure which critics agree with the owner.
- A critic that fails is recorded as failed. It is never counted as a vote.

Providers today: Gemini (several models, temperature set per seat) and Claude
(the subscription; `claude -p` has no temperature setting). A third provider
needs a key the panel may hold, or a small-call route through the gateway: the
fal key stays in the gateway (requirement G1).

## Files

```
runs/<run>/ideas/<id>/
  idea.json                  title, origin, phase, round, archive reason, decisions
  <phase>-r<round>.json      what the owner reviews in that round
  <phase>-r<round>.panel.json
  <pictures>
```

An idea is waiting for agents until the file of its current phase and round
exists, and waiting for the owner after that.

## Processes

- `socialv ideas --run <id>` posts a review thread per idea in
  `approvals/<run>` (label `kind: idea`), applies the owner's decisions, and
  prints a line for each. It uses no language model.
- `socialv critique --run <id> --idea <id>` runs the panel on an idea's current
  version.
- The app's `/ideas/<run>` page shows the cards side by side. Each phase has its
  own page with what waits there and what was greenlit there: `/pitches/<run>`,
  `/stories/`, `/places/`, `/visuals/` and `/storyboards/`. A decision is a
  reply on the board, like every other decision.

The render conductor is not used here: in it, one rejected gate ends the whole
job, and later steps ignore which items were approved.

## Build order

1. Idea cards, review page, archive, panel. **This slice.**
2. Take the patio furniture video through the phases, with the writers run by
   hand. Storyboards play as a rough video with timing and voice.
3. Make the writers roles and the loop inside a phase automatic. Start clones
   from the analysis. Send picture and critic costs through the spending limits
   and the cost log; until then they are outside `run_usd`.

## When an idea reaches video

It gets a run of its own. Takes are stored by scene number within a run, so two
ideas rendered in one run would mix.

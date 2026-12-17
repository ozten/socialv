# Handoff

Written 2026-12-17, 12:50 PST. Code and docs are on `main` and pushed. Delete or
rewrite this file when it goes stale.

## What we are doing

Building the **ideation and video direction pipeline**, and using it for a
**patio furniture video**: cleaning it before winter storage, on 20 acres in
Santa Maria (assumed to be California) in October. Run `patio-01`.

The owner wants ideas to loop, so they gain depth and visual interest. Agreed:

- Three ways in: clone a video, the owner's idea pushed further, from scratch.
- The owner reviews after every phase, can greenlight several ideas at once, and
  passed-on ideas go to an archive (room for later features).
- Judging matters. Multimodal critics from several providers, at several
  temperatures, for diversity.

Design, read this first: `docs/plans/2026-12-17-ideation-pipeline-design.md`.

## Where the patio video stands

Phases: pitch, story ("why we care"), place, visual, storyboard, then a render
plan. `idea.json` holds the current phase, round and every decision: read it
before trusting this table.

| Idea (`ideas/<id>`) | State on 2026-12-17, 12:50 PST |
|---|---|
| One Dollar (`sold-to-me`, was "Pickup at Four") | Visual round 1 waiting for the owner |
| The Last Chair (`last-chair`) | Visual round 1 waiting for the owner |
| The Shed Is Right There (`the-long-carry`) | Story round 1 waiting for the owner |
| Five Chairs (`sixth-chair`) | Archived by the owner: "Kind of a weird story" |

Everything is in `projects/saturday-wash/runs/patio-01/` (git ignores it):
`brief.md`, `spread/`, `ideas/`, `tools/`.

What the owner has said, which outranks the critics:

- The Shed: the journey and the coffee stops are the video. She sits in the dirty
  chair the whole way and cleans it only at the barn, at the end. No brand card.
- The brand card goes in some videos, not all, as a test. One Dollar has it; the
  other two do not. `brief.md` says so.

To fix in the storyboards:

- One Dollar: her bun and phone must be clear in the last shadow. `place.png`
  still shows white straps; they are dark blue now.
- The Last Chair: the worn places must look trodden, not round. Critics find the
  opening, with her head out of the picture, risky.
- The Shed: the chair is dark green, so the haze shows.

**One phase of one idea:**

```sh
P=projects/saturday-wash/runs/patio-01
SOCIALV_PROJECT_DIR=projects/saturday-wash \
  npx tsx $P/tools/develop.mts <id> <phase> $P/tools/job_<phase>_<id>.txt <last version>
```

`<last version>` is such as `place-r1`. Claude and Gemini each write a draft, the
panel picks one, then two rewrites are kept only if most critics prefer them. Five
to ten minutes; loops for different ideas can run together. Write the job file
first: what is fixed, what this phase must find, what the critics keep saying. The
existing ones in `tools/` are the pattern. Check that `best.json` appears. It
always writes to `drafts-<phase>-r1`: for another round, copy that folder first.

Then:

1. Read `best.json` and the critics' notes against `brief.md`, the owner's words
   and the label. Its `changed` describes earlier drafts; rewrite it for the owner
   and say what was dropped.
2. Make the picture (`tools/img.py --size 1K --out ... --prompt FILE ref...`, with
   `assets/actor/presenter_sheet.png` when she is in it). Look at it. A second
   pass that says "make Image 2 again, change only this" fixes faults well. In the
   visual phase, make the first and last frames.
3. Write `ideas/<id>/<phase>-r<round>.json` (schema `IdeaVersion` in
   `src/schemas/idea.ts`). Beats can have a `picture` too.
4. Run `socialv critique`. The review opens as soon as the file appears, so the
   critics' notes arrive a minute later.

## Running things

Project settings, media and plans are under `projects/saturday-wash/`, which git
ignores. Keys are in `.env`, also ignored: never print them.

```sh
export SOCIALV_PROJECT_DIR=projects/saturday-wash
ps -axo pid,etime,command | grep "[s]rc/cli.ts"      # what is already running
bin/socialv review --port 7980                        # the app, new code
SOCIALV_REVIEW_URL=http://127.0.0.1:7980 bin/socialv ideas --run patio-01
bin/socialv critique --run patio-01 --idea <id>
```

- **The owner's decisions do not reach an agent by themselves.** Keep `ideas`
  (or `conductor`) running and watch its output: `idea <id>: greenlight`,
  `again: <note>`, `archive: <reason>`, or for the conductor `gate ...: approve`,
  `revise`, `reject`. Decisions made while it is stopped are applied when it
  starts. Check before saying something is still waiting.
- At the time of writing the app on port 7980 and `ideas` are running; the workers
  and `notify` are not. They stop with the session that started them, so check and
  start what you need. The app on port 7979 belongs to
  another session and has older code, without the ideas page.
- Telegram alerts come only while `notify` runs.
- `up` starts everything for one render plan and exits when its last review is
  decided.

Ideas page:

http://127.0.0.1:7980/ideas/patio-01 is the overview. Each stage has its own page:
`/pitches/patio-01`, `/stories/`, `/places/`, `/visuals/` and `/storyboards/`. Give
the owner the link of the stage.

## The panel of critics

`SEATS` in `src/ideas/panel.ts`: three Gemini seats (temperatures 1.4, 0.8, 0.2)
and two Claude seats (no temperature setting). Seen so far:

- It caught real faults in pictures: a rusty chair, two tables for one.
- All four pitches got "4 of 5 would keep watching", and the sceptic's doubt was
  the harshest every time. The written doubts help; the count does not separate
  ideas yet. Worth improving.
- The shell's `GEMINI_API_KEY` (from `~/.bashrc`) is not valid; the code uses the
  one in `.env` first.
- A third provider was offered to the owner: it needs `OPENAI_API_KEY` in `.env`.
  No answer yet. The fal key stays in the gateway.

## Not built yet

- Writers as roles, and the loop inside a phase, as code (`develop.mts` is the
  hand-run version). Starting a clone from the analysis pipeline.
- Critic and picture costs in the cost log and under `run_usd`. The first pitches
  and panels cost about $1 of Gemini text by estimate, plus six pictures.
- Storyboards that play as a rough cut with timing and voice. The page can show a
  `video` on a card.
- An idea that reaches video gets a run of its own, because takes are stored by
  scene number within a run.

## Finished videos

| Run | Result |
|---|---|
| `lake-ad-01` | Saturday Wash boat ad, done. $40.57 of its $45 limit spent |
| `tire-ad-01` | Tire ad. `renders/cuts/tire-minimax.mp4`: the owner says it "is great" ($2.08). Do not run plan `tire-1` |

Three old reviews of `lake-ad-01` are still open and spend nothing:
`h3-vs-max-2-review`, `full-1-review` (superseded), and `h3-vs-max-review`, which
can never open. The owner has not asked about them.

## Which video model

**People talking: MiniMax H3 Max. B-roll: LTX-2.5 on the Mac, no fees. Seedance
2.5 only for real quality problems.** The owner found LTX's audio and lip sync
slightly off. Numbers and all tests: `docs/cost-optimization.md`.

- H3 Max: $0.08 a second, takes first and last frames, reference pictures and a
  voice recording. `renders/tire-h3max/plan.json` is a plan to copy. Prompts say
  `Image 1`; Seedance's say `@Image1`.
- LTX: `runs/tire-ad-01/renders/local/ltx/mac.sh` has the working commands. Size
  704x1280, 8n+1 frames, about 42 GB of memory, 7 to 16 minutes a clip. Needs
  `HF_HUB_OFFLINE=1` and `AGX_RELAX_CDM_CTXSTORE_TIMEOUT=1`.
- `runs/tire-ad-01/renders/cuts/cut.sh` edits a set of clips, the time-lapse, the
  voice and the end card into the short.
- Voice: Lauren (ElevenLabs), in `socialv.json`. Pictures:
  `gemini-nano-banana-3`. Scripts: `gemini-4-neon`.
- **Before a heavy render on the Mac or on `hebot`, ask whether the owner is
  recording.** On 2026-12-17 they planned 20 minute and much longer recordings
  with ChatStream, which also fills `hebot`'s memory whenever it is open. LTX does
  not fit beside it. Stop only what you started.

## Known gaps

- Approving only some items of a spend leaves the rest as failed tasks, and the
  final review never opens. The app offers all or nothing for that reason.
- The app's approval counts as the owner's because the server listens only on
  this computer. Any program here could press the button.
- Local renders are made by hand. `renders/local/<name>.json` (`LocalTake` in
  `src/schemas/render.ts`) shows one on the approval pages of its scene.
- The app does not open on a phone.

## How the owner wants to work

- Show full URLs as plain text, never labelled links.
- Telegram: one short line, no links.
- Commit to `main` and push, no branches. Stage files by name, never
  `git add -A`; `.DS_Store` stays untracked.
- Keep every test video on disk, out of git.
- Keep the bottle label as generated, with no overlay. End card in the bottom
  third.
- The owner approves spending. An agent prepares the request and never approves
  it.
- Stay within the product label: light-duty cleaner, heavy-duty protectant. Wood
  and fabric are not on it. Water and a brush remove heavy dirt, not Shine.

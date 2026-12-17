# Handoff

Written 2026-12-17, 11:45 PST. Code and docs are on `main` and pushed. Delete or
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

Phases: pitch, story ("why we care"), place, visual, storyboard, then a render plan.

| Idea (`ideas/<id>`) | State |
|---|---|
| Pickup at Four (`sold-to-me`) | Greenlit at pitch. **Needs story round 1** |
| The Last Chair (`last-chair`) | Greenlit at pitch. **Needs story round 1** |
| The Shed Is Right There (`the-long-carry`) | Pitch waiting for the owner |
| Five Chairs (`sixth-chair`) | Archived by the owner: "Kind of a weird story" |

Everything is in `projects/saturday-wash/runs/patio-01/` (git ignores it):
`brief.md`, `spread/` (all eight pitches and the rankings; five were cut before
the owner saw them, and are not in the archive), `ideas/`, `tools/`.

**The story loop:**

- `sold-to-me` finished. The winner is `ideas/sold-to-me/drafts-story-r1/best.json`,
  and `log.json` beside it says how it won. Start at step 1 below.
- `last-chair` **failed after its two first drafts**: Gemini ran out of answer
  space (`MAX_TOKENS`) while rewriting. The limit in `src/ideas/panel.ts` has been
  raised since, so run it again. It starts over. Check that `best.json` appears:
  a failed loop can still end a shell command with exit code 0.

```sh
P=projects/saturday-wash/runs/patio-01
SOCIALV_PROJECT_DIR=projects/saturday-wash \
  npx tsx $P/tools/develop.mts last-chair story $P/tools/job_story.txt
```

It has Claude and Gemini each write a draft, keeps the one the panel prefers,
then tries two rewrites, each kept only if most critics prefer it. It took more
than four minutes an idea. Paths to this repository are written into it. For later
phases it takes a fourth argument, the last version's name, such as `story-r1`, and
needs its own job file.

Then, for each idea:

1. Read `best.json` critically, against `brief.md` and the product label.
2. Make a picture from its `one_image`: `tools/img.py --size 1K --out ... --prompt
   FILE ref...`, with `assets/actor/presenter_sheet.png` as a reference when she
   is in it. Look at the picture.
3. Write `ideas/<id>/story-r1.json` (schema `IdeaVersion` in
   `src/schemas/idea.ts`: `v`, `logline`, `changed`, `text`, `beats`, `picture`;
   no `one_image`).
4. Run `socialv critique`, then let `socialv ideas` open the review.

Write the version file last: `socialv ideas` opens the review within seconds
of its appearing, so do steps 1 to 4 in a draft name and stop it, or accept that
the critics' notes arrive a minute later.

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
- The previous session stopped everything it ran: the app on port 7980, `ideas`,
  both workers and `notify`. Start what you need. The app on port 7979 belongs to
  another session and has older code, without the ideas page.
- Telegram alerts come only while `notify` runs.
- `up` starts everything for one render plan and exits when its last review is
  decided.

Ideas page:

http://127.0.0.1:7980/ideas/patio-01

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

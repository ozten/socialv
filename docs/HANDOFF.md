# Handoff

Written 2026-12-17, 13:35 PST, before the owner restarted. Code and docs are on
`main` and pushed. Delete or rewrite this file when it goes stale.

## Start here

1. Make **One Dollar's 11 clips with LTX** on this Mac. The owner chose it: "We can
   always start with LTX and then escalate to paid models". Everything is ready:

   ```sh
   projects/saturday-wash/runs/one-dollar-01/renders/local/ltx/queue.sh
   ```

   Run it in the background and watch its lines. It has never been run. It waits
   until ChatStream has been closed for two minutes, and stops and later redoes a
   clip if ChatStream opens. ChatStream was recording or streaming when this was
   written, which is why nothing has been rendered. Ask the owner if they are
   recording some other way. Expect 1 to 3 hours.
2. Take **The Shed Is Right There** through its visual phase. Its writing loop was
   left running at the restart. If
   `patio-01/ideas/the-long-carry/drafts-visual-r1/best.json` exists, go to "After
   the loop" below; if not, run the loop again (it starts over, 5 to 10 minutes).
3. Start the app and `ideas` (see "Running things"), and watch `ideas`.

Nothing is waiting for the owner now.

## The patio videos

Short videos about cleaning patio furniture before winter, on 20 acres in Santa
Maria in October, for Shine. Phases: pitch, story, place, visual, storyboard, then
video. Design: `docs/plans/2026-12-17-ideation-pipeline-design.md`. Everything is
in `projects/saturday-wash/runs/patio-01/` (git ignores it). `idea.json` holds the
true phase, round and every decision.

| Idea (`ideas/<id>`) | State |
|---|---|
| One Dollar (`sold-to-me`) | Storyboard greenlit. Being made, in its own run `one-dollar-01` |
| The Shed Is Right There (`the-long-carry`) | Place greenlit. Needs visual round 1 |
| The Last Chair (`last-chair`) | Archived by the owner at visual: "Not that compelling" |
| Five Chairs (`sixth-chair`) | Archived by the owner: "Kind of a weird story" |

What the owner has said, which outranks the critics:

- The Shed: "I liked the idea of the journey across the field and sitting down
  periodically with a cup of coffee. The cleaning just comes at the end." She sits
  in the dirty chair and cleans it only at the barn. No brand card.
- "We shouldn't put the brand card into each and every video. Let's test and put it
  in some." One Dollar has one; The Shed does not.
- They kept the two dry, comic ideas and archived the two quiet, sentimental ones.

### One Dollar: from clips to video

In `projects/saturday-wash/runs/one-dollar-01/`:

- `creative/frames_final/`: first (`a`) and last (`b`) pictures of each clip, and two
  stills of the sign, `still_100` and `still_1`. `creative/shots.md` is the first
  shot list; its strap pictures were replaced later (the straps run side to side).
- `renders/local/ltx/inputs/s01..s11.txt`: the prompts.

Cut order: s01 shove, s02 sign moves to the chair, s03 brush, s04 spray, s05 fog
lifts (caption 3 MINUTES), s06 wipe, s07 she looks at us, `still_100`, s08 sinks into
the chair, s09 a cloud, s10 sign falls face down, s11 her shadow takes the photo,
`still_1`, back to the end of s11 for the line, card.

Still to do, promised to the owner:

- Let the sit (s08) last about 3 seconds. Caption the last line.
- The line "Runs great. I assume." in Lauren's voice (ElevenLabs, not recorded yet;
  the rough cut uses a computer voice). Nobody speaks on camera.
- Two cuts, with and without the brand card, so they can compare. Card:
  `lake-ad-01/renders/comp/endcard.png`. Shutter: `tire-ad-01/audio/shutter.wav`.
- Timing to copy: `patio-01/ideas/sold-to-me/drafts-storyboard-r1/rough.py`; mixing
  and levels: `tire-ad-01/renders/cuts/cut.sh` (LTX sound needs raising a lot).

Look at every clip before cutting. Likely trouble: the moving shadow (s11; the
fallback is cuts between stills), the sign's lettering, hands in s02 and s06. For a
clip that fails twice, offer MiniMax H3 Max: all 11 would be about $3.70, and the
owner approves the exact cost first. A plan holds at most 8 takes.

### The Shed: one phase of one idea

```sh
P=projects/saturday-wash/runs/patio-01
SOCIALV_PROJECT_DIR=projects/saturday-wash npx tsx $P/tools/develop.mts \
  the-long-carry visual $P/tools/job_visual_the-long-carry.txt place-r1
```

General form: `<id> <phase> <job file> <last version>`. Claude and Gemini each write
a draft, the panel picks one, then two rewrites are kept only if most critics prefer
them. Write the job file first: what is fixed, what this phase must find, what the
critics keep saying; copy the ones in `tools/`. It writes to `drafts-<phase>-r1`, so
copy that folder before another round. A 402 from Gemini means its prepaid credit
has run out: the owner tops it up.

After the loop:

1. Read `best.json` and the critics' notes against `brief.md`, the owner's words and
   the label. Its `changed` describes earlier drafts: rewrite it for the owner, and
   say what was dropped.
2. Make the pictures: `tools/img.py --size 1K --out ... --prompt FILE ref...`, with
   `assets/actor/presenter_sheet.png` first when she is in it. Look at each one. A
   second pass, "Make Image 2 again, change only this", fixes faults well and keeps
   a frame locked across many pictures. In the visual phase, make the first and last
   frames. `place-1`, `place-2`, `place-3` and `place.png` are the Shed's look:
   dirty, faded dark green chair; her mug must be the plain steel one in all.
3. Write `ideas/<id>/<phase>-r<round>.json` (`IdeaVersion` in
   `src/schemas/idea.ts`; beats can have a `picture`, a storyboard a `video`).
4. Run `socialv critique`. The review opens as soon as the file appears.

For a storyboard, `sold-to-me/storyboard-r1.json` and `rough.py` are the pattern.

## Running things

Project settings, media and plans are under `projects/saturday-wash/`, which git
ignores. Keys are in `.env`, also ignored: never print them.

```sh
export SOCIALV_PROJECT_DIR=projects/saturday-wash
ps -axo pid,etime,command | grep "[s]rc/cli.ts"      # what is already running
bin/socialv review --port 7980                        # the app
SOCIALV_REVIEW_URL=http://127.0.0.1:7980 bin/socialv ideas --run patio-01
bin/socialv critique --run patio-01 --idea <id>
```

- The app on port 7980, `ideas` and the watcher were stopped for the restart. Any
  `review` process still running belongs to another session (port 7979, older
  code): leave it alone.
- **The owner's decisions do not reach an agent by themselves.** Keep `ideas` (or
  `conductor`) running with its output in a file, and watch that file with Monitor;
  it expires after 30 minutes, so start it again. Lines are `idea <id>: greenlight`,
  `again: <note>`, `archive: <reason>`; for the conductor `gate ...: approve`,
  `revise`, `reject`. Decisions made while it is stopped are applied when it starts.
- Telegram alerts come only while `notify` runs. It is not running.
- `up` starts everything for one render plan and exits when its last review is
  decided.

Each stage has its own page, as the owner asked. Give them the stage's link:

- http://127.0.0.1:7980/pitches/patio-01
- http://127.0.0.1:7980/stories/patio-01
- http://127.0.0.1:7980/places/patio-01
- http://127.0.0.1:7980/visuals/patio-01
- http://127.0.0.1:7980/storyboards/patio-01

http://127.0.0.1:7980/ideas/patio-01 is the overview, with the archive.

## The panel of critics

`SEATS` in `src/ideas/panel.ts`: three Gemini seats (temperatures 1.4, 0.8, 0.2) and
two Claude seats (no temperature setting).

- Their written doubts are worth reading: they caught a half-empty shed, a chair
  that looked clean, and straps running the wrong way.
- The count does not separate ideas well: most versions get 4 or 5 of 5. The idea
  the owner archived had 3 of 5 at its last phase.
- The shell's `GEMINI_API_KEY` (from `~/.bashrc`) is not valid; the code uses the
  one in `.env` first.
- A third provider was offered to the owner: it needs `OPENAI_API_KEY` in `.env`. No
  answer yet. The fal key stays in the gateway.

## Not built yet

- Writers as roles, and the loop inside a phase, as code. Starting a clone from the
  analysis pipeline.
- Critic and picture costs in the cost log and under `run_usd`. Today's are not
  recorded anywhere.
- A way from a greenlit storyboard to a run and a render plan. `one-dollar-01` was
  made by hand and has no `run.json`, so the approval pages do not know it.

## Finished videos

| Run | Result |
|---|---|
| `lake-ad-01` | Saturday Wash boat ad, done. $40.57 of its $45 limit spent |
| `tire-ad-01` | Tire ad. `renders/cuts/tire-minimax.mp4`: the owner says it "is great" ($2.08). Do not run plan `tire-1` |

Three old reviews of `lake-ad-01` are still open and spend nothing:
`h3-vs-max-2-review`, `full-1-review` (superseded), and `h3-vs-max-review`, which can
never open. The owner has not asked about them.

## Which video model

**People talking: MiniMax H3 Max. B-roll: LTX-2.5 on the Mac, no fees. Seedance 2.5
only for real quality problems.** The owner found LTX's audio and lip sync slightly
off. Numbers and all tests: `docs/cost-optimization.md`.

- H3 Max: $0.08 a second, takes first and last frames, reference pictures and a voice
  recording. `tire-ad-01/renders/tire-h3max/plan.json` is a plan to copy. Prompts say
  `Image 1`; Seedance's say `@Image1`.
- LTX: 704x1280, 8n+1 frames, about 42 GB of memory, 7 to 16 minutes a clip. Needs
  `HF_HUB_OFFLINE=1` and `AGX_RELAX_CDM_CTXSTORE_TIMEOUT=1`.
- Voice: Lauren (ElevenLabs), in `socialv.json`. Pictures: `gemini-nano-banana-3`.
  Scripts: `gemini-4-neon`.
- **Before a heavy render on the Mac or on `hebot`, check for ChatStream and ask
  whether the owner is recording.** It records on the Mac and fills `hebot`'s memory
  whenever it is open. LTX does not fit beside it. Stop only what you started.

## Known gaps

- Approving only some items of a spend leaves the rest as failed tasks, and the final
  review never opens. The app offers all or nothing for that reason.
- The app's approval counts as the owner's because the server listens only on this
  computer. Any program here could press the button.
- Local renders are made by hand. `renders/local/<name>.json` (`LocalTake` in
  `src/schemas/render.ts`) shows one on the approval pages of its scene.
- The app does not open on a phone.

## How the owner wants to work

- Show full URLs as plain text, never labelled links.
- Telegram: one short line, no links.
- Commit to `main` and push, no branches. Stage files by name, never `git add -A`;
  `.DS_Store` stays untracked.
- Keep every test video on disk, out of git.
- Keep the bottle label as generated, with no overlay. End card in the bottom third.
- The owner approves spending. An agent prepares the request and never approves it.
- Stay within the product label: light-duty cleaner, heavy-duty protectant. Wood and
  fabric are not on it. Water and a brush remove heavy dirt, not Shine.

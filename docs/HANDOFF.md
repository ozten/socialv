# Handoff

Written 2026-12-16, 17:15 PST. Everything below is on `main` and pushed. All
176 tests and the typecheck passed at commit `e11f926`; only docs changed after
it. Delete or rewrite this file when it goes stale.

## What we are doing

The owner asked for three things after the first finished video (Saturday Wash,
run `lake-ad-01`):

1. **Alerts on Telegram.** Done.
2. **Early approvals handled.** Done. That grew into an approval page in our own
   app, because the board's messages were too long to decide from.
3. **Test new video models** for cost, quality, and whether they run locally on
   the Mac Studio (M2 Max, 64 GB) or a Jetson AGX Orin 64 GB. In progress: five
   hosted models and one local model tried. The Jetson has not been tried.

## Where the model tests stand

Full notes: `docs/cost-optimization.md`, "Other video models to test".

| Model | Scene 6 (7 s) | Verdict so far |
|---|---|---|
| Seedance 2.5 | $3.31, 8 min 43 s | Baseline. Best for product close-ups and hands |
| Seedance 2.5 Flash | $2.12, 2 min | Close to Seedance 2.5 in stills |
| Wan 3.0 | $0.70, 3 min 8 s | Owner: great, but framed too far away |
| MiniMax H3 Max | $0.58, 16 s | **Owner's current pick**; liked the audio |
| MiniMax H3 | $0.42, 16 s | Audio glitch on "cleaner", repaired |
| LTX-2.5, on the Mac Studio | no fees, 12 min 46 s | Face and bottle hold up in stills |
| LTX-2.5, on the Jetson Orin (`hebot`) | no fees, 6 min 13 s | Owner: lip sync looks good |

**Owner's verdict, 2026-12-16 evening:** asked about LTX lip sync in scene 6 and
MiniMax in scenes 3, 7 and 20, "they are all acceptable". Seedance's sound was
much better: the background sounded like a lake, and the sound effects of the
hands were much better too. The MiniMax prompts asked for the same sounds as
the Seedance ones, so the difference is the model. Then, by scene: on scene 3
H3 and H3 Max are "both great"; on scene 20 both are acceptable.

**Sound test:** Seedance's lake sound (`full-1-s04` joined to `full-2-s04`) was
mixed under the H3 Max and LTX takes of scene 6, at the level of Seedance's own
background. The owner: better, but not as good as Seedance. The mixes are
`renders/local/s06-mix-*.mp4`.

The details below are the agent's reading of still frames: the agent cannot
hear audio or judge lip sync.

- **Scenes 3 and 20:** in stills, H3 Max followed the prompts. H3 added a wrong
  bottle in scene 3, and a ring in scene 20, where it also panned away from the
  bottle.
- **Scenes 7-12 (hands and product):** both MiniMax models did worse than
  Seedance: a second bottle on the floor, a red trigger, a barcode on the label,
  and vinyl that does not look wet. Untested idea: say "only one bottle, white
  trigger" in the prompt.
- **H3 repair:** the owner says `fix-a` sounds good and `fix-b` still has the
  fault. Use `fix-a`.
- **LTX is not a like-for-like test.** It starts from one finished photo; the
  hosted models built the scene from separate reference pictures.

## Waiting on the owner

- **Tire ad, run `tire-ad-01`.** The owner wants the full short made twice, with
  MiniMax H3 Max and with LTX-2.5 locally, and Seedance only for clips with real
  quality problems. The five MiniMax clips (plan `tire-h3max`, $2.08) are approved
  and edited: `renders/cuts/tire-minimax.mp4`. The owner: "is great". The LTX version,
  `renders/cuts/tire-ltx.mp4`, is done too. The owner, 2026-12-17: audio and lip sync
  slightly off; good for b-roll, less good for people talking. Its clips come
  from `renders/local/ltx/mac.sh`; `renders/cuts/cut.sh` edits either set to the
  same timing. Plan `tire-1` (Seedance, $12.30) is superseded: do not run it.
- **Approvals do not reach an agent by themselves.** Watch the conductor's output
  for `gate ...: approve`, `revise` or `reject`.
- **hebot is shared with ChatStream**, which starts a 43 GB model server there
  whenever it opens. LTX does not fit beside it.
- **Open reviews**, all just "have you looked at these"; none spends money:

| Review | State |
|---|---|
| `h3-vs-max-2-review` (scene 7) | waiting for a decision |
| `full-1-review` (November) | waiting; superseded by `full-2` |
| `h3-vs-max-review` (scenes 3, 20) | can never open: two of its six renders failed and were redone in `h3-vs-max-2` |

No spend approval is open. Spent on this run: **$40.57 of the $45 limit**
(`run_usd` in the project's `socialv.json`), so $4.43 is left. Raising it is the
owner's decision.

## Ideas before video (new, 2026-12-17)

Design: `docs/plans/2026-12-17-ideation-pipeline-design.md`. Built: idea cards,
the `/ideas/<run>` page, the archive, and the panel of critics. The writers are
still run by hand. The first use is the patio furniture video, run `patio-01`.

```sh
# Puts ideas before the owner and prints each decision. Watch its output.
SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv ideas --run patio-01
# The critics judge one idea's current version (Gemini is paid; not in run_usd yet).
SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv critique --run patio-01 --idea <id>
```

## Running things

Project settings, media and plans are under `projects/saturday-wash/`, which
git ignores. Keys are in `.env`, also ignored: never print them.

```sh
# Is it already running?
lsof -iTCP:7979 -sTCP:LISTEN

# Start the app, workers, spend gateway, Telegram and one render plan
SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv up \
  --run lake-ad-01 --pipeline render --plan h3-vs-max-2

# Let another plan's review finish alongside it
SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv conductor \
  --run lake-ad-01 --pipeline render --plan s06-models
```

- **`up` was still running when this was written**, started by the previous
  session. The `s06-models` review is finished, so it needs no conductor. Do not start a second `up`: the port and the workers would clash.
  Closing that session may stop them.
- `up` exits when its plan's last review is decided, and Telegram and the app
  stop with it. Nothing keeps the app running between jobs yet.
- A new test is a new folder, `renders/<plan>/plan.json`. Copy an existing plan.
  MiniMax and Wan say `Image 1` in prompts, Seedance says `@Image1`. MiniMax
  makes 5 to 15 seconds.

App, on this computer only:

http://127.0.0.1:7979/

Scene 6, hosted models side by side:

http://127.0.0.1:7979/approve/lake-ad-01/msg_f3ec95d52d62c701a6cc6579

Scenes 3 and 20:

http://127.0.0.1:7979/approve/lake-ad-01/msg_5fdcb7e67943a3d1da61938e

Scene 7:

http://127.0.0.1:7979/approve/lake-ad-01/msg_6a43dc2dec953600d24cf192

Scene 6 made on the Mac:

http://127.0.0.1:7979/runs/lake-ad-01/renders/local/s06-ltx-full.mp4

## LTX-2.5 on the Mac Studio

The program is in `~/Projects/ltx-2-mlx` (commit `fb838fb`, outside this repo).
The model is in the Hugging Face cache, 45 GB, without the `dev` transformer
and the LoRA, so only `--distilled` modes work. 54 GB of disk was free.

Scene 6 was made with this. The recording must be at least as long as the clip,
so it is padded with silence first:

```sh
P=$PWD/projects/saturday-wash
M=~/.cache/huggingface/hub/models--dgrauet--ltx-2.5-mlx-q8/snapshots/746ca9aacb697d2c739f544d68b584214dedcc75
ffmpeg -i $P/runs/lake-ad-01/audio/vo_scene_06.mp3 -af apad=whole_dur=7.3 -ar 48000 /tmp/vo6.wav

HF_HUB_OFFLINE=1 AGX_RELAX_CDM_CTXSTORE_TIMEOUT=1 \
~/Projects/ltx-2-mlx/.venv/bin/ltx-2-mlx a2v --distilled --model $M \
  --prompt "..." --audio /tmp/vo6.wav \
  --image $P/assets/actor/shine_modelV2.png 0 1.0 \
  --frame-rate 24 -W 704 -H 1280 -f 169 --seed 606 -o out.mp4
```

- The size is 704x1280: 720p less 16 pixels of width, because sides go in steps
  of 64. It generates at half size, then upscales and refines. Frames are 8n+1.
- Without `AGX_RELAX_CDM_CTXSTORE_TIMEOUT=1`, macOS stops it while the display
  is on. The setting covers that one process.
- It peaked at 42 GB of memory. Give `--model` the local path: the repository
  name would download the 30 GB that was left out.
- This program is for Macs only. A Jetson needs a different one.

The inputs, prompt and settings are also on `hebot` (Linux, ARM) at
`~/Videos/LTX-lake-ad-01-test.zip`, with a README. No model is in it.

## Known gaps

- Approving only some items of a spend leaves the rest as failed tasks, and the
  final review never opens. The app offers all or nothing for that reason. A
  render that fails for good has the same effect (see `h3-vs-max-review`).
- Comments on the board that are not a decision get "I did not understand that".
- The app's approval counts as the owner's because the server listens only on
  this computer. Any program here could press the button.
- Local renders are made by hand: not in a plan or the log. A small
  `renders/local/<name>.json` (`LocalTake` in `src/schemas/render.ts`) puts one
  on the approval pages of its scene, under "Made on this computer".
- The app does not open on a phone; Telegram only says to come and look.
- `docs/openboard-friction.md` has not been updated since November.

## How the owner wants to work

- Show full URLs as plain text, never labelled links.
- Telegram: one short line, no links.
- Commit to `main` and push, no branches. Stage files by name, never
  `git add -A`; `.DS_Store` stays untracked.
- Keep every test video on disk, out of git. No other backup of them is known.
- Keep the bottle label as generated, with no overlay. End card in the bottom
  third.
- The owner approves spending. An agent prepares the request and never approves
  it.

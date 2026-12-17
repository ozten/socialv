# Cost optimization

What we have learned about where the money goes when generating a social
video, and what to do about it. Add to this as we learn more. Prices are
dated because they change.

## What things cost

Read from the providers' pages on 2026-11-21.

| What | Provider and model | Price |
|---|---|---|
| Video, 720p | fal, Seedance 2.5 (`reference-to-video`, `image-to-video`) | about $0.473 per generated second; audio included |
| Video, 720p, Flash tier | fal, Seedance 2.5 Flash | about $0.302 per generated second (not tried yet) |
| Video, 480p | fal, Seedance 2.5 | about $0.2205 per generated second |
| Reference image | fal, Nano Banana Pro (edit) | $0.15 per image |
| Transcription | fal, ElevenLabs Scribe | $0.03 per audio minute |
| Voiceover | ElevenLabs, by subscription | characters from the plan's allowance (481 for the full script) |
| Scene description | Claude Sonnet, one session per shot | about $1.54 for 20 shots |

Video is nearly all of the cost. One pass over a 35 to 40 second video at
720p is about $19; everything else for the same video is under $3.

## Findings

### 1. Seedance's minimum take is 4 seconds, so group short scenes into one take

Seedance 2.5 will not generate less than 4 seconds, and bills every second
it generates. The reference video has 20 scenes, most between 0.6 and 2
seconds long. Rendering each scene as its own take would mean 20 takes of at
least 4 seconds: 80 seconds or more, about $38, of which more than half
would be thrown away in the edit. So rendering 20 short scenes one by one
would cost about double.

What we do instead: group consecutive scenes into one take with cuts inside
it, described shot by shot with timings in the prompt. The Saturday Wash
video is 8 takes totalling 48 seconds (about $22.70) rather than 20 takes.

The trade-off: a grouped take is all or nothing. If one shot inside it is
wrong, the whole take is paid for again. Group scenes that share a setting
and a subject, and keep takes with a speaking presenter separate from
hands-only takes.

Status: it works. Seedance followed timed shot lists of up to six shots in
one take, with hard cuts at roughly the asked times. Two things to plan for:
the cuts land up to half a second off the asked time (find them with scene
detection before editing), and one shot in a grouped take can ignore an
instruction (the tape appeared in a shot that asked for none), so write the
edit to be able to drop a shot.

### 2. Let the voiceover set the take lengths

A take has to be as long as its spoken line. Lauren reads the full script in
37.8 seconds, against a 30 second reference, and scene 6 alone is 6.6
seconds against 3.8. Every extra second of speech is $0.47 of video. Tighten
the script before rendering, not after.

### 3. Test one take before the batch

The first take (scene 6, $3.31) showed that the reference images hold the
presenter, the bottle and the setting. That was worth knowing before
spending $19 on the rest.

### 4. Fix the references once, as images

A reference sheet costs $0.15 and is reused by every take: presenter, bottle,
boat, and the bench before and after. This is cheap next to a single wasted
take caused by the model inventing a different boat.

### 5. Make the before and after obviously different in the reference images

The first reveal take ($5.20) was wasted: the "before" and "after" bench
images were nearly the same and the prompt asked for a "modest" difference,
so both halves of the seat came out identical. Fixing it meant re-rendering
three takes ($11.35) so the dirt matched across them. Before rendering any
before-and-after, put the two reference images side by side at phone size;
if the difference is not obvious there, it will not be in the video. Give
the reveal take an image of the end state as well as the start state.

### 6. Text is cheaper in the edit than in the model

The phone's caller name, the caption and the end card were added in the
edit with tracking and overlays, at no provider cost. The generated product
label was good enough to keep as rendered; replacing it was not worth doing.

### 7. A lip-synced take carries its own audio

Seedance re-voices the reference line with its own timing rather than
playing the recording back. In the edit, use the take's own audio for
speaking shots and the recorded voiceover only over the others; laying the
recording over a speaking take puts the lips out of sync.

### What the first video cost

Saturday Wash, 42.5 seconds: $34.07 through the gateway (11 takes, 72
generated seconds, of which 24 seconds were the redo) plus $0.75 for five
reference images. Renders took 4 to 9 minutes per take, one at a time.

## Other video models to test

Prices from fal's own model pages, read 2026-12-16. The test case is scene 6:
7 seconds, the presenter and the bottle held by reference images, speaking in
sync with a reference recording.

| Model (fal) | Per second | Scene 6 | 48 s of takes | Reference images and audio |
|---|---|---|---|---|
| Seedance 2.5 (today) | $0.473 at 720p | $3.31 | $22.70 | both |
| Seedance 2.5 Flash | $0.302 at 720p | $2.12 | $14.52 | both |
| Wan 3.0 | $0.10 at 720p | $0.70 | $4.80 | both, per fal's overview page only |
| MiniMax H3 Max | $0.08 at 768p | $0.58 | $3.84 plus references | both; reference tokens past 4,096 cost extra |
| MiniMax H3 | $0.06 at 768p | $0.42 | $2.88 | both; $0.08 per image after the fifth |

Lip sync to a reference recording is not promised on any of these pages; the
test has to show it.

**Scene 6 on all four, 2026-12-16 ($3.82).** One take each, same prompt, seed
and references. MiniMax H3 Max is the owner's current choice; more
head-to-head tests are wanted before it replaces Seedance.

| Model | Made in | Result |
|---|---|---|
| Seedance 2.5 Flash | 2 min | Close to Seedance 2.5; re-voices the line |
| Wan 3.0 | 3 min 8 s | Good, but framed much wider than asked; re-voices the line |
| MiniMax H3 Max | 16 s | Good picture and sound; plays our recording back, 0.475 s late, unbroken |
| MiniMax H3 | 16 s | Good picture; plays our recording back in three pieces, smeared for 0.24 s at a join |

In scene 6 the MiniMax models played the reference recording back nearly sample
for sample, so a bad join could be patched from the recording, without paying
for a new take. They do not always: in scenes 3 and 20 both re-voiced or
re-timed the line, so finding 7 holds there. Compare before patching. The offset between the take and the
recording, when it was played back, should be constant; a jump in it, away from a pause, marks a join to
check. Patch at natural speed and leave a short pause filled with the take's own
background sound: the owner found that version clean, and still heard the fault
in one that stretched the word to shorten the pause.

**Scenes 3 and 20 on the two MiniMax models, 2026-12-16 ($1.42).** One take
each, 5 s, about 11 s to make. The owner: scene 3
is great on both models, scene 20 acceptable on both. From frames: H3 Max
followed the prompts in both. H3 put a wrongly labelled bottle in her hand at the
end of scene 3, which asks for none, and in scene 20 gave her a ring and panned
away from the bottle. Both refused scenes 7-12 at first: they take images with a
width of 0.4 to 2.5 times the height, and the hands picture was narrower.

**Sound, 2026-12-16.** The owner found the MiniMax and LTX takes acceptable, but
Seedance's sound much better: its background sounded like a lake, and its sound
effects for the hands were much better. The prompts asked MiniMax for the same
sounds. Mixing Seedance's lake sound under the H3 Max and LTX
takes of scene 6 helped, but the owner still preferred Seedance's own sound.

LTX-2.5, FLUX 3 and Kling v3 show no reference-audio input.

Run locally, on a Mac Studio (M2 Max, 30 GPU cores, 64 GB) or a Jetson AGX
Orin 64 GB. We found no published timing for either machine.

| Model | Licence | Sound | References | Evidence |
|---|---|---|---|---|
| FastMetal-5B (Wan 2.2, 3 steps) | Apache 2.0 | no | none, text only | M4 Max: 81 frames at 704x1280 in 151 s, 9.3 GiB (its developers) |
| LTX-2.5 (22B) | free under $10M revenue | yes | first frame | M1 Max 64 GB: 5 s at 768x448 in 105 s (second hand); 66 GiB download; needs CUDA 12.7 or a community Mac port |
| Wan 2.2 TI2V-5B | Apache 2.0 | no | first frame | M3 Max 64 GB: 5 s at 720p in 96 min, 57 GB peak (one blog) |
| SkyReels V3 | own licence, not read | audio in (avatar model) | 1 to 4 images | CUDA only; no Mac or Jetson evidence |
| MiniMax H3 (33B) | excludes the US, EU, UK and South Korea | yes | images, video, audio | ruled out locally by its licence in those places |

None of the model pages mentions the Jetson or ARM64.

**LTX-2.5 on the Mac Studio, 2026-12-16.** `dgrauet/ltx-2-mlx` with
`dgrauet/ltx-2.5-mlx-q8` (45 GB without the dev transformer and the LoRA),
`a2v --distilled`: scene 6 from one photo and Lauren's recording, 7 s at
704x1280 in 12 min 46 s, 42 GB peak memory. 2 s at 448x832 took 1 min 44 s.
Face and bottle hold up in still frames. It needs
`AGX_RELAX_CDM_CTXSTORE_TIMEOUT=1` while the display is on, or macOS stops it,
and a recording at least as long as the clip (pad it with silence). It starts
from a finished picture rather than reference sheets, so it needs that picture
first.

**LTX-2.5 on the Jetson AGX Orin, 2026-12-16.** ComfyUI on `hebot`, same photo
and recording as the Mac: 7 s at 704x1280 in 6 min 13 s, against 12 min 46 s on
the Mac; 2 s at 448x832 in 2 min 25 s, against 1 min 44 s. Times include loading
the models. One run per size, with different software and model formats, so the
comparison is approximate. It peaked near 39 GB and 72 C. The owner: the lip
sync looks good. In stills the face and the large label hold up; small label text turns to
gibberish, a red and blue strip appears on the bottle's side, and the last frame
has a red mark by her hair. To repeat it, run
`~/Videos/ltx-orin/run_tests.sh full` on `hebot`.

**A whole short on both, 2026-12-16.** The tire ad, five clips, 26 s, each from
the same first frames, and last frames for the tape and the peel.

| | MiniMax H3 Max | LTX-2.5 on the Mac |
|---|---|---|
| Cost and time | $2.08, about 3 min for all five | no fees, about 50 min: 395 to 954 s a clip |
| Owner | "is great" | audio and lip sync slightly off; good for b-roll, less good for people talking |
| Frames | no fault that needs a new take; the reveal points near the middle of the wheel | peel close to MiniMax's; tape hand jumps and fingers turn red for a moment; scrubbed rubber comes out brown |
| Sound of the hand clips | faint, raised 8 to 12 dB | fainter, raised 14 to 23 dB |

H3 Max takes exact first and last frames on both its endpoints, and the voice
recording on `reference-to-video`. The 938 s LTX clip includes a pause of some
minutes. LTX on `hebot` was not tried for this: ChatStream was using its memory.

**Rule from this, 2026-12-17:** people talking go to H3 Max; LTX is for b-roll.

## Ideas not tried yet

- **Flash tier for hands-only takes.** About 36% cheaper per second. Worth
  one comparison take.
- **480p drafts.** Less than half the price; Seedance has a draft mode that
  can be completed at a higher resolution later. Could be used to check a
  shot list before paying for 720p.
- **Fewer, longer takes versus more, shorter ones.** Measure how often a
  grouped take needs a redo; that decides the best group size.
- **Trim the script to the reference's length** before the voiceover is
  generated.

## How spending is controlled

- Caps in the project's `socialv.json`: per run, per day, and the largest
  request that needs no approval.
- Every video request is priced and shown for approval before it is sent;
  the gateway sends only what was approved, unchanged.
- `manifests/cost_log.csv` in the run folder records every paid request.

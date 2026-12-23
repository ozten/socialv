# Clients decide ideas on vibedirector.app

Built 2026-12-23. The owner is stepping out of the loop: the client's people review ideas
at https://vibedirector.app/ideas, and all inference stays on this Mac.

## How it works

    this Mac: ideas/<id>/*.json  --publish-->  S3 _ideas/<client>/...  -->  the site
    this Mac: idea.json  <--board review--  S3 _decisions/<client>/ideas/...  <--  a tap

`socialv feedback --ideas <run>` does both halves every 30 seconds. Two minutes after a tap
it posts the decision in the idea's review on the board, as `feedback`, and the desk
(`src/ideas/desk.ts`) applies it. `socialv ideas` and the local app keep working beside it:
whoever decides first counts.

- Any one person can decide for the client. The others see what was decided.
- A decision names the exact text by its hash. If the version has been rewritten since, it
  is not applied.
- `feedback` is trusted for ideas only. The spend gates (`src/gateway/approval.ts`,
  `src/conductor/engine.ts`) have lists of their own without it.
- An idea whose storyboard is greenlit shows as "Being made", and as "Made" once there is
  a `made.json` beside it.

## Not shown to clients

The critics' remarks, the reasons ideas were archived, and "what changed" on versions that no
longer wait, which were written for the owner. "What changed" on a waiting version is shown,
so write it for the client.

## What the owner no longer does, and what is missing for that

- **A new version is visible to the client within half a minute of being written.** Nobody
  looks at it first: check the label's limits before writing the file.
- **Writing starts on a decision, and stops at a draft.** `socialv write` runs the loop within
  a daily limit for Gemini. Pictures and the version file are still made by an agent session,
  and for now the owner looks before the client does (`<phase>-r<round>.draft.json`).
- **Nobody tells the client that something is waiting.** Telegram reaches only the owner.
- **Greenlit to video is by hand**, and spending still needs the owner's approval.
- **This Mac must be on**, with `feedback` running.

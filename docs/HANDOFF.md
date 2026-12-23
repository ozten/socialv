# Handoff

Written 2026-12-23. Rewrite or delete this file when it goes stale.

## Start here

Start the link between the site and this Mac, and keep its output where you will see it.
It stops when the session that started it ends, and `up` does not start it.

```sh
SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv feedback --ideas patio-01
```

It shows the ideas to the client and applies what they decide. While it is stopped,
decisions wait in S3 and nothing on the site changes. It prints a line for each decision,
such as `Client greenlit Annual Reviews (pitch)`. No client had decided anything yet when
this was written. To see where the ideas stand, read `idea.json` in
`projects/saturday-wash/runs/patio-01/ideas/*/`.

## The goal

The owner is taking themselves out of the loop. The client's two people decide in
https://vibedirector.app instead, and all inference stays on this Mac, started by what
they decide. Built so far, with the design of each in `docs/plans/`:

- **Ideas**, https://vibedirector.app/ideas: pitch to storyboard, with greenlight, another
  round and archive (`2026-12-23-client-ideas-design.md`).
- **Videos**, https://vibedirector.app/videos: swipe or tap to approve, or say what to fix
  (`2026-12-23-approval-feed-design.md`).
- **Archive**, https://vibedirector.app/videos/archive: a video moves there when the client
  downloads it, or with `bin/vibe archive`.

### Next, in the order proposed to the owner

1. **Writing starts on a decision.** Today a greenlight or a note is recorded, then waits
   for an agent session. `runs/patio-01/tools/develop.mts` runs one phase's loop by hand:
   two drafts, the panel, two rewrites. Pictures are made after it with `tools/img.py`. It
   spends prepaid Gemini credit that no cost log records, so it needs a daily limit.
2. **Tell the client's people that something is waiting.** Telegram reaches only the owner.
3. **From a greenlit storyboard to a render plan.** By hand today.
4. **The fixing agent.** A "Fix it" on a video becomes a task for `editor` in
   `feedback/<client>`, and nothing claims it. Step 3 of the approval feed design.

### Asked, and not answered yet

- May the automatic writing be built now, switched off until there is a daily limit?
- What is the daily limit for Gemini?
- The email addresses of the client's two people. Nobody has checked who is in
  `VIBE_ACCESS`, and the second person probably has no access. Each needs a Clerk
  invitation and an entry there, then a deploy.
- May up to 8 pictures and one round of critics be made for The Shed Is Right There? The
  price is unknown: log what it uses.
- The owner had decided to see a fixed video before the client does. Does that still hold?

## Where the ideas are

| Idea (`ideas/<id>`) | State |
|---|---|
| Annual Reviews (`furniture-reviews`) | Pitch, waiting for a decision |
| The Carport (`carport-eviction`) | Pitch, waiting for a decision |
| Brutal October (`california-winter-parka`) | Pitch, waiting for a decision |
| The Shed Is Right There (`the-long-carry`) | Needs visual round 1. The writing is done, in `drafts-visual-r1/best.json`; it needs pictures. "After the loop" in `docs/video-production-notes.md` says how |
| One Dollar (`sold-to-me`) | Storyboard greenlit. Two cuts are in `runs/one-dollar-01/renders/cuts/`; whether the owner has watched them is not recorded |
| Let Set Five Minutes (`five-minute-vultures`) | Made: it is the published Vulture Timer |
| The Last Chair, Five Chairs | Archived |

**A new `<phase>-r<round>.json` is in front of the client within half a minute of being
written, with nobody looking first.** Make the pictures before writing it, check it against
the product label in `brief.md`, and write `changed` for the client, not the owner.

## What exists

`web/README.md` explains the site: uploading, giving someone access, running, deploying.

| Part | Where |
|---|---|
| Upload, list, remove, archive | `bin/vibe`, `src/media/vibe.ts` |
| Ideas on the site | `web/app/ideas/`, `web/lib/ideas.ts` |
| Video feed and archive | `web/app/videos/` |
| Decisions: rules, S3 | `web/lib/decisions.ts`, `web/lib/decision-store.ts`; the site and the Mac both use them |
| The link on this Mac | `src/feedback/index.ts` (videos), `src/feedback/ideas.ts` (ideas) |
| Idea reviews on the board | `src/ideas/desk.ts` |
| Who sees what | `web/lib/access.ts`, `web/lib/session.ts` |
| AWS setup, already run | `web/infra/aws.sh`: bucket `vibedirector-media`, role `vibedirector-web` |

Tests are in `test/web/`, `test/feedback/`, `test/media/` and `test/ideas/`.

- In the bucket: videos under `<client>/`, decisions under `_decisions/`, ideas under
  `_ideas/`. The site can write only under `_decisions/`.
- The board profile `feedback` is trusted to decide ideas, and nothing that spends.
- Vercel project `vibedirector` is not connected to Git: a push deploys nothing. Deploy
  from `web/` with `npx vercel@latest deploy --prod --yes` (about a minute). The old
  version can answer for a few seconds after it says it is done.
- Settings and the AWS role are for production only, so a preview deployment will not work.
- Clerk app VibeDirector: invite-only, by magic link or emailed code. The link must be
  opened in the browser that asked for it.

### Not tested

The live pages while signed in, a real phone, and a Telegram alert from `feedback`. All of
it was tested on a local copy, in Chrome at phone size; the video feed also in WebKit.

### Things that will trip you

- **The repository is public.** Clients' names and addresses stay out of it: addresses go
  in Vercel's `VIBE_ACCESS` and in Clerk. `docs/inbox/` is left uncommitted for that
  reason: ask the owner before committing it.
- To test signed in: use the app's Clerk development instance, create a user
  (`...+clerk_test@example.com`) and a sign-in token through its API, and open
  `/sign-in?__clerk_ticket=<token>`. Or send a session token as `Authorization: Bearer`.
  Use a throwaway client folder, and remove it, its `_decisions/` and `_ideas/`, and the
  user afterwards.
- `clerk api` hangs without a terminal: give it `< /dev/null`. `clerk init` installs agent
  skills into the home folder: do not run it.
- Clerk's form takes on the page's styles. Keep our CSS from reaching inside it.
- Next.js 16 calls middleware `proxy.ts`, and writes `web/AGENTS.md` itself. Its guides are
  in `web/node_modules/next/dist/docs/`.
- The Chrome extension was not connected. Headless Chrome through `playwright-core` worked.

### Loose ends

- The Tire Ad file was not found on this Mac, and the copy in the bucket may be the only
  one. `tire-ad-01/renders/cuts/cut.sh` is there; nobody has checked that it can rebuild it.
- Neither video in the bucket records its run: they were pushed before `vibe` did that.
  Vulture Timer is `vultures-01/renders/cuts/vultures-v3.mp4`, built by `cut2.py` from
  `v3.json`.
- The AWS login on this Mac is a permanent key of the account's root user. A limited user
  would be safer. The owner has been told.
- Vercel's Hobby plan is meant for non-commercial use. The owner has been told.

## The video work

How videos are made, which models to use and what the owner likes:
`docs/video-production-notes.md`. Other sessions' processes were running when this was
written: `up`, `conductor`, `review`, `notify` and workers for `vultures-01`, and
`ideas --run patio-01`. Leave them alone unless the owner says otherwise. That `ideas` runs
older code that ignores clients' decisions, which is harmless: `feedback` applies them.

## Checks

```sh
npx tsc --noEmit                    # the CLI and its tests
npx vitest run                      # about 15 seconds
(cd web && npx tsc --noEmit && npx next build)   # the build needs Clerk keys set
```

## How the owner wants to work

- Commit to `main` and push, no branches. Stage files by name, never `git add -A`.
- Show full URLs as plain text, never labelled links.
- The owner approves spending.

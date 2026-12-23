# Handoff

Written 2026-12-23. Rewrite or delete this file when it goes stale.

## Start here

Start the link between the site and this Mac, and the writer, with their output in files. Do
not watch them: the owner does not want tokens spent on that, and will come and ask. They stop when the session that started them ends, and `up` does not start
them.

```sh
export SOCIALV_PROJECT_DIR=projects/saturday-wash
bin/socialv feedback --ideas patio-01
bin/socialv write --run patio-01
```

`write` prints `draft ready: ...` when an idea needs pictures: see "From a draft to the client".
`feedback` shows the ideas to the client and applies what they decide. While it is stopped,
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

- **Admin**, https://vibedirector.app/admin: for people with `*` in `VIBE_ACCESS`. What is
  greenlit, by whom, and what waits for the owner, such as a draft that needs pictures
  (`web/lib/admin.ts`). Others get "not found".

### Next, in the order proposed to the owner

1. **Pictures and the version file without an agent.** Writing now starts on a decision
   (`socialv write`), and stops at a finished draft.
2. **Tell the client's people that something is waiting.** Telegram reaches only the owner.
3. **From a greenlit storyboard to a render plan.** By hand today.
4. **The fixing agent.** A "Fix it" on a video becomes a task for `editor` in
   `feedback/<client>`, and nothing claims it. Step 3 of the approval feed design.

### What the owner decided on 2026-12-23

- Automatic writing: yes. Gemini may cost $5 a day (`gemini.day_usd` in the project's
  `socialv.json`).
- For now the owner looks at each new version, in the session that is running, before the
  client does. The same goes for fixed videos. Later they want to be out of the loop.
- The client's people share one email address, which already has access.

### From a draft to the client

1. Read `ideas/<id>/drafts-<phase>-r<round>/best.json` against the product label in `brief.md`
   and the client's notes.
2. Make the pictures with `bin/socialv picture`, and look at each. To hold a pose across
   places, make one picture and ask for "Image 2 again" with only the world changed.
3. Write `<phase>-r<round>.draft.json` (`IdeaVersion`), with `changed` written for the client.
   Nobody is shown that name. `bin/socialv critique` judges it.
4. Show the owner. When they agree, rename it to `<phase>-r<round>.json`: **the client sees it
   within half a minute.** The critics' file still fits, because the text is the same.

`bin/socialv gemini-cost` shows what Gemini cost, by day and purpose. Measured so far: a picture
$0.05 to $0.08, a round of critics $0.21 without pictures and $0.29 with six. A writing loop
should be about $0.85: no whole one has been measured. `tools/develop.mts`, `img.py` and `neon.py`
in `runs/patio-01/` are the old way, and spend without a record or a limit: do not use them.

## Where the ideas are

| Idea (`ideas/<id>`) | State |
|---|---|
| Annual Reviews (`furniture-reviews`) | Pitch, waiting for a decision |
| The Carport (`carport-eviction`) | Pitch, waiting for a decision |
| Brutal October (`california-winter-parka`) | Pitch, waiting for a decision |
| The Shed Is Right There (`the-long-carry`) | Visual round 1, waiting for a decision: the owner agreed to show it. The oak picture's light should be more amber: fix it at the storyboard |
| One Dollar (`sold-to-me`) | Storyboard greenlit. Two cuts are in `runs/one-dollar-01/renders/cuts/`; whether the owner has watched them is not recorded |
| Let Set Five Minutes (`five-minute-vultures`) | Made: it is the published Vulture Timer |
| The Last Chair, Five Chairs | Archived |

## What exists

`web/README.md` explains the site: uploading, giving someone access, running, deploying.

| Part | Where |
|---|---|
| Upload, list, remove, archive | `bin/vibe`, `src/media/vibe.ts` |
| Ideas on the site | `web/app/ideas/`, `web/lib/ideas.ts` |
| Video feed and archive | `web/app/videos/` |
| Decisions: rules, S3 | `web/lib/decisions.ts`, `web/lib/decision-store.ts`; the site and the Mac both use them |
| The link on this Mac | `src/feedback/index.ts` (videos), `src/feedback/ideas.ts` (ideas) |
| Writing on a decision | `src/ideas/writer.ts` |
| Gemini: calls, prices, the daily limit | `src/ideas/gemini.ts`; the record is `.socialv/gemini.jsonl` in the project |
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

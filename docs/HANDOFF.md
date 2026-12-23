# Handoff

Written 2026-12-22. Rewrite or delete this file when it goes stale.

## Next: the approval feed

V0 of https://vibedirector.app is done: the owner uploads a video with `bin/vibe`, and
the first client signs in and downloads it. The client has done this for real.

The owner wants the approval feed next. The product notes are in `docs/inbox/SCRATCH.md`,
under "Approval of finished videos". In short: finished videos in a TikTok-style feed.
Swipe to approve, or tap a reason to fix it ("wrong info", "too salesy", "doesn't sound
like me").

The owner decided, 2026-12-22:

- **The client's approval counts.** The owner keeps control of the budget and the API keys.
- **A tapped reason goes straight into the pipeline**, with no stop at the owner first.
- **Voice notes wait** for a later version.

Read together: a tap may start work by itself, but anything that costs money still
goes through the owner's spending approval, as now. The keys stay on this Mac, not on
the site. Confirm that reading when showing the design.

Nothing is designed or built yet. Agree a short design with the owner first.

### To settle in the design

- **Where decisions are kept.** There is no database, and the site can only read S3.
  Small JSON files in S3 would need write access added to the role `vibedirector-web`,
  limited to where they go. The other way is a small database.
- **If they go in the same bucket, not as `<folder>/<file>`.** `parseKey` in
  `web/lib/access.ts` takes any key of that shape for a client's video, so
  `decisions/x.json` would show up as a video for someone who sees every client.
- **Which cut was judged.** `vibe push --replace` puts a new cut under the same key. A
  decision must name the exact file, such as by its ETag, so that an approval does not
  carry over to a new cut.
- **How a tapped reason reaches the pipeline.** The pipeline runs on this Mac, so
  something here has to fetch decisions from the site's store, as `ideas` does from the
  board. Decide what happens while it is not running.
- **What the pipeline does with one.** Nothing takes a finished cut and a reason today.
  `revise` with notes exists at the conductor's gates (`src/conductor/`), but recent
  cuts were assembled by scripts in the run folder. `vibe push` also does not record
  which run a video came from, and a fix needs to know.
- **The board trusts only the owner's handle** (`owner` in `src/config.ts`). A client's
  decision must not be posted as the owner's, or it could approve spending.
- **Can the client undo** an approval or a reason?
- **Phones first.** Swiping needs a button that does the same. Downloading must still work.

## What exists

`web/README.md` explains the site: uploading, giving someone access, running, deploying.

| Part | Where |
|---|---|
| Upload, list, remove | `bin/vibe`, `src/media/vibe.ts`; tests in `test/media/` |
| Who sees what | `web/lib/access.ts` (no network), `web/lib/session.ts`; tests in `test/web/` |
| S3 lists and links | `web/lib/media.ts` |
| Pages | `web/app/`: `/`, `/sign-in`, `/videos`, `/videos/file` |
| AWS setup, already run | `web/infra/aws.sh`: bucket `vibedirector-media`, role `vibedirector-web` |

- Vercel project `vibedirector`, in the owner's personal team. It is not connected to
  Git: a push deploys nothing. Deploy from `web/` with
  `npx vercel@latest deploy --prod --yes` (about a minute).
- Settings exist for production only, so a preview deployment will not work. The AWS
  role also accepts production only.
- Clerk app VibeDirector: invite-only; magic link, or an emailed code. No passwords.
  The link must be opened in the browser that asked for it. The owner and the client
  both have accounts. The `vercel` and `clerk` programs are logged in on this Mac.
- In the bucket: `saturday-wash/Tire Ad.mp4` and `saturday-wash/Vulture Timer.mp4`.

### Things that will trip you

- **The repository is public.** Client email addresses go in Vercel's `VIBE_ACCESS` and
  in Clerk, never in a file here. `docs/inbox/` is left uncommitted for that reason: ask
  the owner before committing it.
- `clerk init` installs agent skills into the home folder. Do not run it here.
- To test signed-in pages without the real accounts: use a Clerk development instance,
  create a user and a session through its API, and send the session token as
  `Authorization: Bearer`. The site accepts it. Use a throwaway client folder in the
  bucket, and remove it afterwards.
- Clerk's form takes on the page's styles. Keep the CSS for our own headings from
  reaching inside it.
- Next.js 16 calls middleware `proxy.ts`. Its guides are in `web/node_modules/next/dist/docs/`.
- Next.js itself writes `web/AGENTS.md`.

### Loose ends

- The AWS default login on this Mac is the account's root user. A limited user for
  uploads would be safer. The owner has been told.
- Vercel's Hobby plan is meant for non-commercial use. The owner has been told.

## The video work

How the videos are made, which models to use and what the owner likes are in
`docs/video-production-notes.md`. Another session has been working on `vultures-01`, and
its processes (`up`, `conductor`, workers, `review`) and `ideas --run patio-01` were
running when this was written. Leave them alone unless the owner says otherwise.

## Checks

```sh
npx tsc --noEmit                    # the CLI and its tests
npx vitest run                      # about 15 seconds; includes the site's access rules
(cd web && npx tsc --noEmit && npx next build)   # the build needs Clerk keys set
```

## How the owner wants to work

- Commit to `main` and push, no branches. Stage files by name, never `git add -A`.
- Show full URLs as plain text, never labelled links.
- The owner approves spending.

## After the feed, from the inbox

Weekly pitches with moving previews, fed by the `ideas` pipeline; ways for the client to
give input and film clips; a check of voice, call to action and facts before the final
render. The notes themselves defer automatic intake, scheduling and reporting winners.

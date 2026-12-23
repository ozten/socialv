# Handoff

Written 2026-12-23. Rewrite or delete this file when it goes stale.

## Next: take the owner out of the loop

Clients now decide ideas at https://vibedirector.app/ideas. The owner wants the client's people to
decide in their place. How it works and what is missing:
`docs/plans/2026-12-23-client-ideas-design.md`. The largest gap is that nothing starts writing
when a decision arrives.

## Also next: the fixing agent

The approval feed is live at https://vibedirector.app/videos, and `socialv feedback`
brings decisions to the board and Telegram. Design, and what step 3 should do:
`docs/plans/2026-12-23-approval-feed-design.md`.

- **`feedback` must be running** for anything to arrive:
  `SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv feedback --ideas patio-01`. `up` does not start it.
- **Nothing claims the fix tasks yet.** They wait for `editor` in `feedback/<client>`.
  Until step 3, someone has to act on them.
- **The two videos in the bucket do not say which run they came from**: they were pushed
  before that was recorded. Vulture Timer is `vultures-01/renders/cuts/vultures-v3.mp4`
  (same size), built by `cut2.py` from `v3.json`.
- **The Tire Ad file was not found on this Mac**, only `tire-ad-01/renders/cuts/cut.sh`.
  Nobody has checked that the script can rebuild it. The bucket may hold the only copy.

## What exists

`web/README.md` explains the site: uploading, giving someone access, running, deploying.

| Part | Where |
|---|---|
| Upload, list, remove | `bin/vibe`, `src/media/vibe.ts`; tests in `test/media/` |
| Ideas for clients | `web/app/ideas/`, `web/lib/ideas.ts`, `src/feedback/ideas.ts` |
| The feed | `web/app/videos/feed.tsx`, `web/app/videos/decisions/route.ts` |
| Decisions: rules, S3 | `web/lib/decisions.ts`, `web/lib/decision-store.ts`; used by both sides |
| Decisions to the board | `src/feedback/`; tests in `test/feedback/` |
| Who sees what | `web/lib/access.ts` (no network), `web/lib/session.ts`; tests in `test/web/` |
| S3 lists and links | `web/lib/media.ts` |
| Pages | `web/app/`: `/`, `/sign-in`, `/videos`, `/videos/archive`, `/videos/file` |
| AWS setup, already run | `web/infra/aws.sh`: bucket `vibedirector-media`, role `vibedirector-web` |

- Vercel project `vibedirector`, in the owner's personal team. It is not connected to
  Git: a push deploys nothing. Deploy from `web/` with
  `npx vercel@latest deploy --prod --yes` (about a minute).
- Settings exist for production only, so a preview deployment will not work. The AWS
  role also accepts production only.
- Clerk app VibeDirector: invite-only; magic link, or an emailed code. No passwords.
  The link must be opened in the browser that asked for it. The owner and the client
  both have accounts. The `vercel` and `clerk` programs are logged in on this Mac.
- In the bucket: `saturday-wash/Tire Ad.mp4` and `saturday-wash/Vulture Timer.mp4`, both published and in the archive.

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

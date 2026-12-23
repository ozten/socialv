# vibedirector.app

Where clients sign in, decide ideas, and watch, approve and download their videos. Next.js on Vercel, sign-in by
Clerk, files in a private S3 bucket.

## Giving someone a video

```sh
bin/vibe push saturday-wash path/to/cut.mp4 --name "One Dollar.mp4"
bin/vibe ls
bin/vibe rm saturday-wash "One Dollar.mp4"
bin/vibe archive saturday-wash "One Dollar.mp4"
```

It uses the `aws` program and its default account; `AWS_PROFILE` picks another. The
video is on the site at once, with no deploy. Push a cut from its run folder
(`runs/<run>/...`), so that a fix knows what it was made from.

A video moves from "To review" to "Archive" when the client downloads it, or with
`vibe archive`. The mark belongs to that cut, so a new one comes back for review.

## Hearing back

```sh
SOCIALV_PROJECT_DIR=projects/saturday-wash bin/socialv feedback --ideas patio-01
```

Keep it running: it shows the run's ideas on `/ideas`, and brings what the client decides to
the board and Telegram. Decisions
made while it is stopped wait. Designs: `2026-12-23-approval-feed-design.md` and
`2026-12-23-client-ideas-design.md` in `docs/plans/`.

## Giving someone access

Two things are needed, and either one alone shows them nothing:

1. An invitation in Clerk, which is set to invite-only.
2. An entry in `VIBE_ACCESS` in the Vercel project, `email=client`, separated by commas.
   `*` in place of a client is every client. It takes effect at the next deploy.

Addresses belong in those settings, never in this repository, which is public.

## How it fits together

- `bin/vibe` writes to `s3://vibedirector-media/<client>/<name>`.
- `/videos` lists the folders the signed-in person may see. `/videos/file` checks again
  and redirects to a link straight to S3 that works for 15 minutes, so no video passes
  through Vercel.
- `/videos/decisions` records an approval or a fix under `_decisions/` in the same bucket.
- Vercel holds no AWS key. Its production deployments take the role `vibedirector-web`,
  which can read this bucket and write only under `_decisions/`. `infra/aws.sh` created the bucket and the role.

## Running and deploying

Copy `.env.example` to `.env.local` and fill it in, then `npm install` and `npm run dev`.
Deploy from this folder with `npx vercel@latest deploy --prod`.

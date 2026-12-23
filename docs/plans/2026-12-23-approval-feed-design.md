# The approval feed

Agreed with the owner on 2026-12-23. Steps 1 and 2 are built; step 3 is not.

Clients watch finished videos at https://vibedirector.app/videos, one per screen, and
approve each or say what to fix.

## Decided

- The client's approval counts. The owner keeps the budget and the API keys.
- A tapped reason starts work by itself. Anything that costs money still waits for the
  owner's spending approval.
- The owner sees a fixed cut before the client does, and one tap sends it on.
- Voice notes wait for a later version.

## Step 1: the feed

- Swipe up for the next video, right to approve. Buttons do the same.
- "Fix it" offers "Wrong info", "Too salesy" and "Doesn't sound like me", with a line of
  text that can be left empty.
- An approval can be undone at any time. A fix can be undone until this Mac takes it.
- A client's download moves the cut to the archive (`/videos/archive`), where it can still be
  watched, downloaded and sent for a fix. `vibe archive` does the same by hand. The mark is
  `_decisions/<client>/<etag>/archived.json`, so a new cut comes back for review.
- `POST /videos/decisions` checks who is asking, that they may see the video, and that
  its ETag is still the one they watched. If a new cut has replaced it, the page loads that.

## Where decisions are kept

In the videos' bucket, one file per decision, never changed:

    _decisions/<client>/<etag>/<id>.json
    _decisions/<client>/<etag>/<id>.settled.json     "undone" or "started"

- The ETag names the exact cut, so no decision carries over to a new one.
- S3 lets only the first writer create the settled file, so an undo and a start cannot
  both win.
- No client's name can start with an underscore, so none of this is taken for a video.
- The site's role may write under `_decisions/` and nowhere else.

The owner asked about a SQLite database per client. celld is discontinued. Turso is the
likely choice once pitches, client input or scheduling need related records that change;
until then files need no new service. `web/lib/decision-store.ts` is all that would change.

## Step 2: from a tap to this Mac

`socialv feedback` asks S3 every 30 seconds, and passes a decision on two minutes after
the tap. While it is stopped, decisions wait in S3 and the client can still undo.

- A fix becomes a task for `editor` in `feedback/<client>`, with the reason, their words,
  and the run and cut the video came from. An approval becomes a note there.
- It posts as `feedback`, which no gate trusts, so it cannot approve spending. `@` in a
  client's words is replaced, so that they cannot call an agent.
- Each also sends one line to Telegram.
- `vibe push` records the run and the cut when the file is in a run folder.

## Step 3: the fixing agent (not built)

An agent claims the task and works in the run folder. Free changes (captions, trims,
order, takes already made) it makes itself; a new clip or voice line goes through the
spending gate. The owner gets the new cut to watch, and one tap sends it with
`vibe push --replace`. Start with Vulture Timer: `cut2.py` builds it from `v3.json`.

"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { NOTE_LIMIT } from "../../lib/decisions.ts";
import { PHASE_NAMES, PHASES, type IdeaKind, type IdeaStanding, type Subject } from "../../lib/ideas.ts";

const DONE: Record<IdeaKind, string> = { greenlight: "greenlit this", again: "asked for another round", archive: "archived this" };

export function Decide({ subject, standing: first }: { subject: Subject; standing: IdeaStanding | null }) {
  const router = useRouter();
  const [standing, setStanding] = useState(first);
  const [asking, setAsking] = useState<"again" | "archive" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // The name matters only when it was someone else.
  const [mine, setMine] = useState(false);
  const next = PHASES[PHASES.indexOf(subject.phase) + 1];

  async function send(body: object, own: boolean) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/ideas/decisions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...subject, ...body }),
      });
      if (response.status === 401) return setMessage("You were signed out. Reload the page to sign in again.");
      if (!response.ok && response.status !== 409) throw new Error(String(response.status));
      const { standing: now, problem } = (await response.json()) as { standing?: IdeaStanding | null; problem?: string };
      if (problem === "moved-on") {
        setMessage("This idea has moved on. Loading where it is now…");
        router.refresh();
        return;
      }
      if (now !== undefined) setStanding(now);
      setMine(own && !problem);
      setAsking(null);
      if (problem === "started") setMessage("We have already started on this one.");
      if (problem === "decided") setMessage("Someone answered this one just before you.");
    } catch {
      setMessage("That did not go through. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const decide = (kind: IdeaKind) => send({ action: "decide", kind, note }, true);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (asking) void decide(asking);
  }

  return (
    <div className="decide">
      {standing ? (
        <div className="answered">
          <p>
            <strong>
              {mine ? "You" : (standing.decision.name ?? "Your team")} {DONE[standing.decision.kind]}.
            </strong>
            {standing.decision.note && ` “${standing.decision.note}”`}
          </p>
          {!standing.started && (
            <button type="button" disabled={busy} onClick={() => send({ action: "undo", id: standing.decision.id }, false)}>
              Undo
            </button>
          )}
        </div>
      ) : asking ? (
        <form onSubmit={submit}>
          <label htmlFor="note">{asking === "again" ? "What should change?" : "Why not this one? (optional)"}</label>
          <textarea id="note" rows={3} maxLength={NOTE_LIMIT} required={asking === "again"} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="row">
            <button type="button" disabled={busy} onClick={() => setAsking(null)}>
              Back
            </button>
            <button type="submit" className="yes" disabled={busy || (asking === "again" && !note.trim())}>
              {asking === "again" ? "Ask for another round" : "Archive it"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => setAsking("archive")}>
              Archive
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking("again")}>
              Another round
            </button>
            <button type="button" className="yes" disabled={busy} onClick={() => decide("greenlight")}>
              Greenlight
            </button>
          </div>
          <p className="quiet">After a greenlight: {next ? PHASE_NAMES[next].toLowerCase() : "we make the video"}.</p>
        </>
      )}
      <p className="message" role="status">
        {message}
      </p>
    </div>
  );
}

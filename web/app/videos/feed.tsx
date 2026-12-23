"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { NOTE_LIMIT, REASONS, type Reason, type Standing } from "../../lib/decisions.ts";

export interface Item {
  video: string;
  etag: string;
  title: string;
  about: string;
  standing: Standing | null;
}

/** Where the videos are shown. In the archive there is nothing left to approve. */
export type Place = "review" | "archive";

const link = (key: string, how: string) => `/videos/file?${new URLSearchParams({ key, how })}`;
/** How far to the right a swipe must go to approve, in pixels. */
const SWIPE = 110;

interface FeedProps {
  items: Item[];
  place: Place;
  /** Whether this person's downloads move a video to the archive. */
  archives: boolean;
}

export function Feed({ items, place, archives }: FeedProps) {
  const [active, setActive] = useState(0);
  // Browsers play a video by themselves only without sound. One tap turns it on for all of them.
  const [sound, setSound] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { root: list.current, threshold: 0.6 },
    );
    for (const child of list.current!.children) seen.observe(child);
    return () => seen.disconnect();
  }, [items]);

  return (
    <div className="feed" ref={list} tabIndex={0} role="region" aria-label="Videos, one per screen">
      {items.map((item, i) => (
        <Card
          key={`${item.video} ${item.etag}`}
          item={item}
          place={place}
          archives={archives}
          index={i}
          active={i === active}
          near={Math.abs(i - active) <= 1}
          sound={sound}
          onSound={setSound}
        />
      ))}
    </div>
  );
}

interface CardProps {
  item: Item;
  place: Place;
  archives: boolean;
  index: number;
  active: boolean;
  near: boolean;
  sound: boolean;
  onSound: (on: boolean) => void;
}

function Card({ item, place, archives, index, active, near, sound, onSound }: CardProps) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const loaded = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [standing, setStanding] = useState(item.standing);
  const [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [paused, setPaused] = useState(true);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const [dx, setDx] = useState(0);

  useEffect(() => {
    const v = video.current!;
    if (active && !fixing) void v.play().catch(() => {});
    else v.pause();
  }, [active, fixing]);

  async function send(body: object) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/videos/decisions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: item.video, etag: item.etag, ...body }),
      });
      if (response.status === 401) {
        setMessage("You were signed out. Reload the page to sign in again.");
        return;
      }
      if (response.status === 404) {
        setMessage("This video is no longer here. Reload the page.");
        return;
      }
      if (!response.ok && response.status !== 409) throw new Error(String(response.status));
      const { standing: now, problem } = (await response.json()) as { standing?: Standing | null; problem?: string };
      if (problem === "new-cut") {
        setMessage("There is a newer version of this video. Loading it…");
        router.refresh();
        return;
      }
      if (now !== undefined) setStanding(now);
      setFixing(false);
      if (problem === "started") setMessage("We have already started on this one.");
      if (problem === "decided") setMessage("This one was already answered.");
    } catch {
      setMessage("That did not go through. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const approve = () => send({ action: "decide", kind: "approve" });

  const canSwipe = place === "review" && standing === null && !fixing && !busy;
  function down(e: PointerEvent) {
    if (canSwipe && e.isPrimary && e.pointerType !== "mouse") start.current = { x: e.clientX, y: e.clientY };
  }
  function move(e: PointerEvent) {
    if (!start.current || !e.isPrimary) return;
    const right = e.clientX - start.current.x;
    setDx(right > 10 && right > Math.abs(e.clientY - start.current.y) ? right : 0);
  }
  function up(e: PointerEvent) {
    if (!start.current || !e.isPrimary) return;
    if (e.type === "pointerup" && dx >= SWIPE) void approve();
    start.current = null;
    setDx(0);
  }

  function toggle() {
    const v = video.current!;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }
  /** The link to the file lasts 15 minutes, so a video left open longer needs a fresh one. */
  function reload() {
    const v = video.current!;
    if (Date.now() - loaded.current < 60_000) return;
    const back = v.currentTime;
    v.load();
    v.addEventListener("loadedmetadata", () => (v.currentTime = back), { once: true });
    if (active) void v.play().catch(() => {});
  }

  return (
    <section className="card" data-index={index} aria-label={item.title}>
      <div
        className="stage"
        style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 60}deg)` } : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <video
          ref={video}
          src={link(item.video, "watch")}
          preload={near ? "metadata" : "none"}
          muted={!sound}
          loop
          playsInline
          onClick={toggle}
          onPlay={() => setPaused(false)}
          onPause={() => setPaused(true)}
          onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            loaded.current = Date.now();
            setLength(e.currentTarget.duration);
          }}
          onError={reload}
        />
        {dx > 0 && <div className={dx >= SWIPE ? "swiped ready" : "swiped"}>{dx >= SWIPE ? "Let go to approve" : "Approve"}</div>}
        <div className="play-row">
          <button type="button" onClick={toggle} aria-label={paused ? "Play" : "Pause"}>
            {paused ? "▶" : "❚❚"}
          </button>
          <input
            type="range"
            aria-label="Position in the video"
            min={0}
            max={length || 1}
            step={0.1}
            value={at}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => (video.current!.currentTime = Number(e.target.value))}
          />
          <button type="button" onClick={() => onSound(!sound)}>
            {sound ? "Mute" : "Tap for sound"}
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="title">
          <div>
            <h2>{item.title}</h2>
            <p>{item.about}</p>
          </div>
          <a
            href={link(item.video, "download")}
            onClick={() => place === "review" && archives && setMessage("Downloading. You will find it in your archive from now on.")}
          >
            Download
          </a>
        </div>
        {standing ? (
          <div className="answered">
            <p>
              {standing.decision.kind === "approve" ? (
                <strong>Approved ✓</strong>
              ) : (
                <>
                  <strong>Got it, we’re on it.</strong> {REASONS[standing.decision.reason].label}
                  {standing.decision.note && `: “${standing.decision.note}”`}
                </>
              )}
            </p>
            {!standing.started && (
              <button type="button" disabled={busy} onClick={() => send({ action: "undo", id: standing.decision.id })}>
                Undo
              </button>
            )}
          </div>
        ) : fixing ? (
          <Fix busy={busy} onCancel={() => setFixing(false)} onSend={(reason, note) => send({ action: "decide", kind: "fix", reason, note })} />
        ) : (
          <div className="choices">
            <button type="button" disabled={busy} onClick={() => setFixing(true)}>
              Fix it
            </button>
            {place === "review" && (
              <button type="button" className="yes" disabled={busy} onClick={approve}>
                Approve
              </button>
            )}
          </div>
        )}
        <p className="message" role="status">
          {message}
        </p>
      </div>
    </section>
  );
}

function Fix({ busy, onCancel, onSend }: { busy: boolean; onCancel: () => void; onSend: (reason: Reason, note: string) => void }) {
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (reason) onSend(reason, note);
  }
  return (
    <form className="fix" onSubmit={submit}>
      <div className="reasons" role="group" aria-label="What should we fix?">
        {(Object.keys(REASONS) as Reason[]).map((r) => (
          <button key={r} type="button" aria-pressed={r === reason} onClick={() => setReason(r)}>
            {REASONS[r].label}
          </button>
        ))}
      </div>
      {reason && (
        <input
          type="text"
          aria-label={REASONS[reason].ask}
          placeholder={REASONS[reason].ask}
          maxLength={NOTE_LIMIT}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      <div className="choices">
        <button type="button" disabled={busy} onClick={onCancel}>
          Back
        </button>
        <button type="submit" className="yes" disabled={busy || !reason}>
          Send
        </button>
      </div>
    </form>
  );
}

// Tells the owner on Telegram when the board needs them: a process that
// follows the board and forwards messages from the conductor or the gateway
// that mention the owner, in `alerts` and `approvals/`. It is apart from the
// conductor so that a slow or failing Telegram never holds up a run. It only
// sends; it never calls getUpdates, so it can share a bot with another program.

import { createHash } from "node:crypto";
import path from "node:path";
import { BoardError, type BoardEvent, type Message } from "openboardlol";
import { connect } from "../board/connect.ts";
import { ALERTS, CONDUCTOR, GATEWAY } from "../channels.ts";
import { handleOf, type Config } from "../config.ts";
import { MissingKeyError, providerKey } from "../gateway/keys.ts";
import { readIfExists, writeAtomic } from "../step/files.ts";

export interface TelegramSettings {
  token: string;
  chatId: string;
}

export const MISSING_SETTINGS =
  "set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in <project>/secrets.env or this repository's .env (see the README)";

/** The bot and chat to use, looked up like a provider key; null unless both are set. */
export function telegramSettings(projectDir: string, env: NodeJS.ProcessEnv = process.env, files?: string[]): TelegramSettings | null {
  try {
    return {
      token: providerKey("TELEGRAM_BOT_TOKEN", projectDir, env, files),
      chatId: providerKey("TELEGRAM_CHAT_ID", projectDir, env, files),
    };
  } catch (error) {
    if (error instanceof MissingKeyError) return null;
    throw error;
  }
}

export interface SendOptions {
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

/** Telegram refused, or could not be reached. The message never holds the token. */
export class TelegramError extends Error {
  constructor(
    message: string,
    /** Whether sending the same message later could work. */
    readonly retryable: boolean,
    readonly retryAfterSecs?: number,
  ) {
    super(message);
  }
}

export async function sendTelegram(settings: TelegramSettings, text: string, opts: SendOptions = {}): Promise<void> {
  const timeout = AbortSignal.timeout(15_000);
  let response: Response;
  try {
    response = await (opts.fetch ?? fetch)(`https://api.telegram.org/bot${settings.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: settings.chatId, text, link_preview_options: { is_disabled: true } }),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    });
  } catch {
    // The original error is dropped: it can name the URL, which holds the token.
    throw new TelegramError("could not reach Telegram", true);
  }
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { description?: string; parameters?: { retry_after?: number } };
  throw new TelegramError(
    `Telegram answered ${response.status}: ${body.description ?? "no description"}`,
    response.status === 429 || response.status >= 500,
    body.parameters?.retry_after,
  );
}

/** The Telegram text for a board message, or null when it is not for the owner's phone. */
export function notificationFor(config: Config, channel: string, message: Message): string | null {
  if (channel !== ALERTS && !channel.startsWith("approvals/")) return null;
  // Only our own code speaks here: an agent that mentions the owner does not reach the phone.
  if (![CONDUCTOR, GATEWAY].some((p) => message.by.handle === handleOf(config, p))) return null;
  if (message.deleted_at) return null;
  if (!message.mentions?.some((m) => m.handle === config.owner && !m.profile)) return null;

  // The first paragraph says what is wanted; a packet's items stay on the board.
  const lead = message.text
    .replaceAll(`@${config.owner}`, "")
    .trim()
    .split(/\n\s*\n/)[0]!
    .replace(/\*\*|`/g, "")
    .trim();
  const review = /^Review page: (https?:\/\/\S+)$/m.exec(message.text)?.[1];
  const head = channel === ALERTS ? "Alert" : review ? "Waiting for your decision" : "About your reply";
  const url = new URL(config.boardUrl);
  url.search = new URLSearchParams({ board: config.boardName, channel, thread: message.thread_id }).toString();
  const where = channel === ALERTS ? config.boardName : `${config.boardName}, ${channel.slice(channel.indexOf("/") + 1)}`;
  return `${head} (${where})\n\n${lead.length > 1000 ? `${lead.slice(0, 999)}…` : lead}\n\n${channel !== ALERTS && review ? review : url}`;
}

export interface NotifyOptions {
  signal?: AbortSignal;
  send?: (text: string) => Promise<void>;
  onReady?: () => void;
  log?: (line: string) => void;
  /** First delay between retries, in ms. */
  retryMs?: number;
}

/** Follows the board until `signal` aborts. The cursor is on disk, so a restart misses nothing. */
export async function runNotify(config: Config, settings: TelegramSettings, opts: NotifyOptions = {}): Promise<void> {
  const { signal } = opts;
  const log = opts.log ?? ((line) => process.stderr.write(`socialv notify: ${line}\n`));
  const send = opts.send ?? ((text) => sendTelegram(settings, text, { signal }));
  const me = connect(config, "notify");
  const query = { types: ["message.posted"] };
  const boardKey = createHash("sha256").update(`${config.boardUrl}\n${config.boardName}`).digest("hex").slice(0, 12);
  const cursorFile = path.join(config.projectDir, ".socialv", `notify-${boardKey}.cursor`);
  const firstDelay = opts.retryMs ?? 1000;
  let delay = firstDelay;

  const deliver = async (event: BoardEvent) => {
    if (event.channel !== ALERTS && !event.channel.startsWith("approvals/")) return;
    const thread = await me.thread(event.thread_id);
    const message = [thread.root, ...thread.replies].find((m) => m.id === event.message_id);
    const text = message && notificationFor(config, event.channel, message);
    if (!text) return;
    for (let wait = firstDelay; !signal?.aborted; wait = Math.min(wait * 2, 60_000)) {
      try {
        await send(text);
        log(`sent ${event.message_id}`);
        return;
      } catch (error) {
        if (signal?.aborted) return;
        const retryable = !(error instanceof TelegramError) || error.retryable;
        log(`${(error as Error).message}${retryable ? "; will retry" : `; ${event.message_id} was not sent`}`);
        if (!retryable) return;
        const asked = error instanceof TelegramError && error.retryAfterSecs ? error.retryAfterSecs * 1000 : 0;
        await sleep(Math.max(wait, asked), signal);
      }
    }
  };

  let ready = false;
  while (!signal?.aborted) {
    try {
      let after = (await readIfExists(cursorFile))?.trim() || undefined;
      if (!after) {
        after = (await me.poll({ ...query, limit: 1 }, signal)).cursor;
        await writeAtomic(cursorFile, after);
      }
      if (!ready) {
        ready = true;
        opts.onReady?.();
      }
      for await (const event of me.events({ ...query, after }, { signal })) {
        delay = firstDelay;
        await deliver(event);
        // Stopped while a message was still unsent: leave it for the next start.
        if (signal?.aborted) return;
        await writeAtomic(cursorFile, event.cursor);
      }
    } catch (error) {
      if (signal?.aborted) return;
      // The board refused our cursor: follow from now.
      if (error instanceof BoardError && error.status === 400) await writeAtomic(cursorFile, "");
      log(`${error instanceof Error ? error.message : String(error)}; retrying in ${delay / 1000}s`);
      await sleep(delay, signal);
      delay = Math.min(delay * 2, 30_000);
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

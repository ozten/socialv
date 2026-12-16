import type { Message } from "openboardlol";
import { afterAll, beforeAll, expect, test } from "vitest";
import { earlyNotice } from "../../src/board/gate.ts";
import { withoutProviderKeys } from "../../src/gateway/keys.ts";
import { notificationFor, runNotify, sendTelegram, TelegramError, telegramSettings } from "../../src/notify/telegram.ts";
import { testConfig, waitFor } from "../conductor/helpers.ts";
import { startBoard, type TestBoard } from "../helpers/board.ts";

const settings = { token: "123:secret", chatId: "42" };
let tb: TestBoard;
beforeAll(async () => {
  tb = await startBoard("notify-test");
  await tb.as("observer").post("setup", "test board up");
});
afterAll(() => tb.stop());

function start(send: (text: string) => Promise<void>) {
  const controller = new AbortController();
  let onReady!: () => void;
  const ready = new Promise<void>((resolve) => (onReady = resolve));
  const done = runNotify(testConfig(tb), settings, { signal: controller.signal, send, onReady, log: () => {}, retryMs: 20 });
  return { ready, stop: () => (controller.abort(), done) };
}

test("forwards packets, notices and alerts for the owner, and nothing else; a restart misses and repeats nothing", async () => {
  const sent: string[] = [];
  let failures = 1;
  const send = async (text: string) => {
    if (failures-- > 0) throw new TelegramError("could not reach Telegram", true);
    sent.push(text);
  };
  const first = start(send);
  await first.ready;
  const conductor = tb.as("conductor");
  const { id: gate } = await conductor.post("approvals/r1", "Approval gate: Take review");
  await tb.as("toy-writer").reply(gate, "@local look at this");
  await tb.as("toy-writer").post("alerts", "@local not from our code");
  await conductor.post("progress/r1", "@local milestone");
  await conductor.reply(gate, earlyNotice("local"));
  await conductor.reply(gate, "@local **Take review: t1** (revision 1)\n\nReview page: http://x/y\n\nSummary\n\n1. private detail");
  await waitFor("two messages", async () => sent.length >= 2);
  await first.stop();

  await tb.as("gateway").post("alerts", "@local Stage render (revision 1) of run r1 failed 3 times and is left failed. Last reason: long");
  const second = start(send);
  await waitFor("the alert", async () => sent.length >= 3);
  await second.stop();

  expect(sent).toHaveLength(3);
  // One short line each, and nothing to click.
  expect(sent).toEqual(["A reply of yours was not counted", "Ready: Take review: t1", "Failed: render"]);
}, 30_000);

test("a spend says how many and how much", () => {
  const message = {
    by: { handle: "local/conductor" }, mentions: [{ handle: "local" }],
    text: "@local **Spend approval: t1** (revision 1) 2 videos, about $1.26, at most $1.43.\n\nReview page: http://x/y",
  } as unknown as Message;
  expect(notificationFor(testConfig(tb), "approvals/r1", message)).toBe("Approve 2 videos? $1.26");
});

test("sendTelegram posts to the chat, and its errors never hold the token", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const reply = (status: number, body: unknown) =>
    (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;

  await sendTelegram(settings, "hello", { fetch: reply(200, { ok: true }) });
  expect(calls[0]!.url).toBe("https://api.telegram.org/bot123:secret/sendMessage");
  expect(calls[0]!.body).toMatchObject({ chat_id: "42", text: "hello" });

  const fail = (f: typeof fetch) => sendTelegram(settings, "x", { fetch: f }).catch((e: unknown) => e as TelegramError);
  expect(await fail(reply(429, { description: "slow down", parameters: { retry_after: 7 } }))).toMatchObject({ retryable: true, retryAfterSecs: 7 });
  expect(await fail(reply(401, { description: "Unauthorized" }))).toMatchObject({ retryable: false });
  const network = await fail((async (url: string) => {
    throw new Error(`failed: ${url}`);
  }) as unknown as typeof fetch);
  expect(network).toMatchObject({ retryable: true });
  expect(String(network)).not.toContain("secret");
});

test("needs both settings, and the token is stripped from workers", () => {
  expect(telegramSettings("/nowhere", { TELEGRAM_BOT_TOKEN: "a" }, [])).toBeNull();
  expect(telegramSettings("/nowhere", { TELEGRAM_BOT_TOKEN: "a", TELEGRAM_CHAT_ID: "b" }, [])).toEqual({ token: "a", chatId: "b" });
  expect(withoutProviderKeys({ TELEGRAM_BOT_TOKEN: "a", HOME: "/h" })).toEqual({ HOME: "/h" });
});

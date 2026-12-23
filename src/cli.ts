// The socialv command. Each subcommand loads the config and calls one entry
// point. Entry points are imported only when their command runs, so that
// `socialv step` (started by `openboard tasks run` for every task) starts fast.

import path from "node:path";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { loadConfig, type Config } from "./config.ts";

const USAGE = `socialv: agents that produce social videos, coordinated over Openboard

Usage: socialv <command> [options]

Commands:
  up --run <id>           Start everything for local development: a board if none
                          is running, the review server, every worker and the conductor
  conductor --run <id>    Run a pipeline for one run (exit 0 completed, 3 rejected)
  step <role>             Work the task in BOARD_TASK as <role> (run by \`openboard tasks run\`)
  worker --role <role>    Claim and work tasks for a tool or agent role, forever
  mentions --role <role>  Answer mentions for an advisory role, forever
  ideas --run <id>        Put a run's ideas before the owner and apply the decisions, forever
  critique --run <id> --idea <id>
                          Have the panel of critics judge an idea's current version
  write --run <id>        Write an idea's next version when a decision asks for it, forever
  picture --out <png> --prompt <file> [picture...]
                          Make one picture with Gemini
  gemini-cost             What Gemini has cost, by day and purpose
  feedback [--client <c>] Bring what a client decides on vibedirector.app to the board, forever
  notify [--test]         Send alerts and waiting approvals to the owner on Telegram
  review [--port N]       Serve review pages and run files on 127.0.0.1

Run \`socialv <command> --help\` for a command's options.
Settings come from the environment: BOARD_URL, BOARD_NAME, SOCIALV_PROJECT_DIR,
SOCIALV_OWNER, SOCIALV_REVIEW_URL, SOCIALV_RUNTIME.
`;

type Options = NonNullable<ParseArgsConfig["options"]>;
type Values = Record<string, string | boolean | undefined>;

interface Command {
  usage: string;
  options: Options;
  /** How many, or `any`. */
  positionals: number | "any";
  /** Returns the exit code. `signal` aborts on SIGINT or SIGTERM, when `handlesSignals`. */
  run(config: Config, values: Values, positionals: string[], signal: AbortSignal): Promise<number>;
  handlesSignals: boolean;
}

/** 130 for SIGINT, 143 for SIGTERM. */
const signalExit = (signal: AbortSignal) => (signal.reason === "SIGINT" ? 130 : 143);
const help = { help: { type: "boolean", short: "h" } } as const satisfies Options;
const pipelineOptions = {
  run: { type: "string" },
  pipeline: { type: "string" },
  source: { type: "string" },
  plan: { type: "string" },
} as const satisfies Options;

const COMMANDS: Record<string, Command> = {
  up: {
    usage: `Usage: socialv up --run <id> [--pipeline <name>] [--source <path>] [--plan <name>]

Starts a local board at BOARD_URL if none answers there (data in
<project>/.board; an already-running board is left alone), the review server,
a worker for every tool and agent role, a mention loop for every advisory role,
and the conductor for the run. Each runs as a child process with its output
prefixed; workers that exit are restarted. Ctrl-C stops everything.
Exits with the conductor's code. --pipeline, --source and --plan are passed to the
conductor; see \`socialv conductor --help\`.
`,
    options: { ...help, ...pipelineOptions },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const run = required(values, "run");
      const { runUp } = await import("./up.ts");
      return runUp(config, { run, pipeline: optional(values, "pipeline"), source: optional(values, "source"), plan: optional(values, "plan"), signal });
    },
  },
  conductor: {
    usage: `Usage: socialv conductor --run <id> [--pipeline <name>] [--source <path>] [--plan <name>]

Runs a pipeline for one run. The first start records the pipeline and its
parameters in <project>/runs/<id>/run.json; a restart reads them from there
and needs no flag (it continues the run's latest job). Naming another
pipeline starts a further job on the same run.

  --pipeline <name>   demo (the default), analysis or render
  --source <path>     analysis only: the reference video, relative to the
                      project folder. Default: \`source\` in the project's
                      socialv.json, else source/original.mov
  --plan <name>       render only: the plan in the run folder at
                      renders/<name>/plan.json. A run can have many.

Exit codes: 0 completed, 3 rejected, 130/143 stopped by SIGINT/SIGTERM.
`,
    options: { ...help, ...pipelineOptions },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const run = required(values, "run");
      const { runConductor } = await import("./conductor/index.ts");
      const outcome = await runConductor(config, {
        run,
        pipeline: optional(values, "pipeline"),
        params: { source: optional(values, "source"), plan: optional(values, "plan") },
        signal,
      });
      if (outcome === "completed") return 0;
      if (outcome === "rejected") return 3;
      return signal.aborted ? signalExit(signal) : 1;
    },
  },
  step: {
    usage: `Usage: socialv step <role>

Works the task named by BOARD_TASK as <role> and exits with its status.
Started by \`openboard tasks run\`; not usually run by hand.
`,
    options: { ...help },
    positionals: 1,
    handlesSignals: false,
    async run(config, _v, positionals) {
      const { runStep } = await import("./step/index.ts");
      return runStep(config, positionals[0]!, process.env);
    },
  },
  worker: {
    usage: `Usage: socialv worker --role <role>

Claims and works tasks for one tool or agent role until stopped.
`,
    options: { ...help, role: { type: "string" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const role = required(values, "role");
      const { runWorker } = await import("./step/index.ts");
      await runWorker(config, role, { signal });
      return signal.aborted ? signalExit(signal) : 0;
    },
  },
  mentions: {
    usage: `Usage: socialv mentions --role <role>

Answers mentions of one advisory role until stopped.
`,
    options: { ...help, role: { type: "string" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const role = required(values, "role");
      const { runMentions } = await import("./step/index.ts");
      await runMentions(config, role, { signal });
      return signal.aborted ? signalExit(signal) : 0;
    },
  },
  ideas: {
    usage: `Usage: socialv ideas --run <id>

Opens a review on the board for every idea in runs/<id>/ideas that has a new
version, applies the owner's decisions, and prints a line for each. Stops on
Ctrl-C. Uses no language model.
`,
    options: { ...help, run: { type: "string" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const { runIdeas } = await import("./ideas/desk.ts");
      await runIdeas(config, required(values, "run"), { signal });
      return signalExit(signal);
    },
  },
  critique: {
    usage: `Usage: socialv critique --run <id> --idea <id>

Has every critic on the panel judge the idea's current version against
runs/<id>/brief.md, and writes <phase>-r<round>.panel.json beside it. Before
there is a version it judges <phase>-r<round>.draft.json, which the client does
not see. Calls Gemini (paid, within the day's limit) and Claude (the
subscription).
`,
    options: { ...help, run: { type: "string" }, idea: { type: "string" } },
    positionals: 0,
    handlesSignals: false,
    async run(config, values) {
      const { critique, verdict } = await import("./ideas/panel.ts");
      const idea = required(values, "idea");
      const panel = await critique(config, required(values, "run"), idea);
      const v = verdict(panel);
      for (const r of panel.results.filter((r) => r.error)) process.stderr.write(`${idea}: ${r.seat.id} did not answer: ${r.error}\n`);
      process.stdout.write(
        `${idea}: ${v.keepWatching} of ${v.answered} would keep watching${v.better ? `, ${v.better.yes} of ${v.better.of} prefer it to the last version` : ""}\n`,
      );
      return v.answered > 0 ? 0 : 1;
    },
  },
  write: {
    usage: `Usage: socialv write --run <id>

When a decision sends an idea to a new phase or round, has Claude and Gemini
write it and the critics judge it, and leaves the winner in
ideas/<idea>/drafts-<phase>-r<round>/best.json. The client does not see that: it
still needs pictures and a version file. Gemini is paid for, within
gemini.day_usd in the project's socialv.json; without that setting nothing is
spent. Stops on Ctrl-C, and goes on from the last finished step when started
again.
`,
    options: { ...help, run: { type: "string" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const run = required(values, "run");
      const { runWriter } = await import("./ideas/writer.ts");
      const { sendTelegram, telegramSettings } = await import("./notify/telegram.ts");
      const settings = telegramSettings(config.projectDir);
      await runWriter(config, run, {
        signal,
        log: (line) => void process.stdout.write(`${line}\n`),
        tell: async (text) => {
          if (settings) await sendTelegram(settings, text, { signal });
        },
      });
      return signalExit(signal);
    },
  },
  picture: {
    usage: `Usage: socialv picture --out <file.png> --prompt <file> [--for <words>] [--size 1K|2K] [picture...]

Makes one 9:16 picture with Gemini. The prompt calls the pictures given Image 1,
Image 2 and so on, in order. Never replaces a file. Keeps the prompt beside the
picture, prints what it cost, and keeps to the day's Gemini limit.

  --for <words>   what the cost is recorded under; default: the file's name
`,
    options: { ...help, out: { type: "string" }, prompt: { type: "string" }, for: { type: "string" }, size: { type: "string" } },
    positionals: "any",
    handlesSignals: false,
    async run(config, values, pictures) {
      const size = optional(values, "size") ?? "1K";
      if (size !== "1K" && size !== "2K") throw new UsageError("--size is 1K or 2K");
      const out = required(values, "out");
      const promptFile = required(values, "prompt");
      const { makePicture } = await import("./ideas/picture.ts");
      const usd = await makePicture(config, { out, promptFile, pictures, size, purpose: optional(values, "for") ?? path.basename(out) });
      process.stdout.write(`${out} $${usd.toFixed(3)}\n`);
      return 0;
    },
  },
  "gemini-cost": {
    usage: `Usage: socialv gemini-cost

What Gemini has cost, by day and purpose, from .socialv/gemini.jsonl. A call
whose answer never came counts as the most it could have cost. The record starts
on 2026-12-23.
`,
    options: { ...help },
    positionals: 0,
    handlesSignals: false,
    async run(config) {
      const { dayLimit, dayOf, readSpending } = await import("./ideas/gemini.ts");
      const limit = dayLimit(config.projectDir);
      const days = new Map<string, Map<string, number[]>>();
      for (const l of readSpending(config.projectDir)) {
        const day = dayOf(new Date(l.at));
        const purposes = days.get(day) ?? new Map<string, number[]>();
        days.set(day, purposes.set(l.for, [...(purposes.get(l.for) ?? []), l.usd]));
      }
      const sum = (usd: number[]) => usd.reduce((a, b) => a + b, 0);
      for (const [day, purposes] of days) {
        process.stdout.write(`${day}  $${sum([...purposes.values()].flat()).toFixed(2)} of $${limit.toFixed(2)}\n`);
        for (const [what, usd] of purposes) process.stdout.write(`  $${sum(usd).toFixed(3)}  ${what} (${usd.length})\n`);
      }
      return 0;
    },
  },
  feedback: {
    usage: `Usage: socialv feedback [--client <name>]

Asks S3 every 30 seconds for what the client decided on vibedirector.app, and
passes each on two minutes after the tap: a fix becomes a task in
feedback/<client>, an approval a note there. Each also goes to Telegram when it
is set up. Decisions made while this is stopped wait. Uses no language model
and approves no spending. Needs the AWS login that \`vibe\` uses.

  --client <name>   the client's folder; default: the project folder's name
  --ideas <runs>    also show the ideas of these runs to the client, and apply
                    what they decide; separate several with commas. A new version
                    is visible to them within half a minute of being written
`,
    options: { ...help, client: { type: "string" }, ideas: { type: "string" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const client = optional(values, "client") ?? path.basename(config.projectDir);
      const { isClient } = await import("../web/lib/access.ts");
      if (!isClient(client)) throw new UsageError(`"${client}" is not a client's folder`);
      const { runFeedback } = await import("./feedback/index.ts");
      const runs = optional(values, "ideas")?.split(",").map((r) => r.trim()) ?? [];
      if (!runs.every(isClient)) throw new UsageError("--ideas takes run names, separated by commas");
      await runFeedback(config, client, runs, signal);
      return signalExit(signal);
    },
  },
  notify: {
    usage: `Usage: socialv notify [--test]

Sends the owner a Telegram message when the conductor or the gateway mentions
them in alerts or approvals. Started by \`socialv up\` when TELEGRAM_BOT_TOKEN
and TELEGRAM_CHAT_ID are set. It only sends: decisions are made on the board.

  --test   send one test message and exit
`,
    options: { ...help, test: { type: "boolean" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      const { MISSING_SETTINGS, runNotify, sendTelegram, telegramSettings } = await import("./notify/telegram.ts");
      const settings = telegramSettings(config.projectDir);
      if (!settings) throw new UsageError(MISSING_SETTINGS);
      if (values.test) {
        await sendTelegram(settings, `socialv test: notifications for ${config.boardName} will arrive here.`, { signal });
        process.stdout.write("sent\n");
        return 0;
      }
      await runNotify(config, settings, { signal });
      return signalExit(signal);
    },
  },
  review: {
    usage: `Usage: socialv review [--port N]

Serves gate pages and run files from <project>/runs on 127.0.0.1. The port
defaults to the one in SOCIALV_REVIEW_URL; 0 picks a free one.
`,
    options: { ...help, port: { type: "string" } },
    positionals: 0,
    handlesSignals: true,
    async run(config, values, _p, signal) {
      let port: number | undefined;
      if (values.port !== undefined) {
        port = Number(values.port);
        if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`--port must be a port number`);
      }
      const { runReview } = await import("./review/index.ts");
      const server = await runReview(config, { port, signal });
      process.stdout.write(`review server at ${server.url}/\n`);
      await new Promise<void>((resolve) => {
        if (signal.aborted) resolve();
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      await server.close();
      return signalExit(signal);
    },
  },
};

class UsageError extends Error {}

function optional(values: Values, name: string): string | undefined {
  const value = values[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value === "") throw new UsageError(`--${name} needs a value`);
  return value;
}

function required(values: Values, name: string): string {
  const value = values[name];
  if (typeof value !== "string" || value === "") throw new UsageError(`--${name} is required`);
  return value;
}

/** Runs the CLI and returns the exit code. */
export async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined || name === "--help" || name === "-h" || name === "help") {
    const topic = name === "help" ? rest[0] : undefined;
    if (topic !== undefined) {
      const command = COMMANDS[topic];
      if (!command) return unknown(topic);
      process.stdout.write(command.usage);
      return 0;
    }
    (name === undefined ? process.stderr : process.stdout).write(USAGE);
    return name === undefined ? 2 : 0;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) return unknown(name);

  let values: Values;
  let positionals: string[];
  try {
    const parsed = parseArgs({ args: rest, options: command.options, allowPositionals: true, strict: true });
    values = parsed.values as Values;
    positionals = parsed.positionals;
    if (values.help) {
      process.stdout.write(command.usage);
      return 0;
    }
    if (command.positionals !== "any" && positionals.length !== command.positionals) {
      throw new UsageError(
        command.positionals ? `expected ${command.positionals} argument(s)` : `unexpected argument: ${positionals[0]}`,
      );
    }
  } catch (error) {
    process.stderr.write(`socialv ${name}: ${(error as Error).message}\n\n${command.usage}`);
    return 2;
  }

  const controller = new AbortController();
  const onSignal = (sig: NodeJS.Signals) => {
    if (controller.signal.aborted) process.exit(sig === "SIGINT" ? 130 : 143);
    controller.abort(sig);
  };
  if (command.handlesSignals) {
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  }
  try {
    const config = loadConfig();
    return await command.run(config, values, positionals, controller.signal);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`socialv ${name}: ${error.message}\n\n${command.usage}`);
      return 2;
    }
    if (controller.signal.aborted) return signalExit(controller.signal);
    process.stderr.write(`socialv ${name}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    return 1;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

function unknown(name: string): number {
  process.stderr.write(`socialv: unknown command "${name}"\n\n${USAGE}`);
  return 2;
}

const isMain = process.argv[1] !== undefined && import.meta.filename === (await realpathOrSelf(process.argv[1]));

async function realpathOrSelf(file: string): Promise<string> {
  const { realpath } = await import("node:fs/promises");
  try {
    return await realpath(file);
  } catch {
    return file;
  }
}

if (isMain) {
  const code = await main(process.argv.slice(2));
  // Let stdout and stderr drain, then exit even if something left a handle open.
  process.exitCode = code;
  await Promise.all([process.stdout, process.stderr].map((s) => new Promise((resolve) => s.write("", resolve))));
  process.exit(code);
}

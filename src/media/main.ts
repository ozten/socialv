import { main } from "./vibe.ts";

process.exitCode = await main(process.argv.slice(2));

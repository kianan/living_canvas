import { runCli } from "./liveChecks.mjs";

const exitCode = await runCli(process.argv.slice(2), {
  fetch: globalThis.fetch,
  stdout: (line) => console.log(line),
  stderr: (line) => console.error(line),
});

process.exitCode = exitCode;

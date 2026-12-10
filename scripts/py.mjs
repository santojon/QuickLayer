// Runs Python with the arguments given: the repository's virtual environment when there is one,
// so the lint and the tests use the tools pinned there, the system's otherwise.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const local = process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python3";
const python = existsSync(local) ? local : "python3";
const run = spawnSync(python, process.argv.slice(2), { stdio: "inherit" });
process.exit(run.status ?? 1);

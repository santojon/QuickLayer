// node scripts/backend.mjs [platform...]: builds the backend's release program for each platform
// (all of them by default) into bin/<platform>/quicklayer-backend, where main.py looks for it.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const crate = join(root, "native");
const PROGRAM = "quicklayer-backend";

// The Linux program links against glibc 2.31, so it starts on systems older than the build one.
const LINUX = "x86_64-unknown-linux-gnu";
const WINDOWS = "x86_64-pc-windows-gnu";
const MAC = ["aarch64-apple-darwin", "x86_64-apple-darwin"];

const fileOf = (platform) => (platform.startsWith("windows") ? `${PROGRAM}.exe` : PROGRAM);
export const binary = (platform) => join(root, "bin", platform, fileOf(platform));

// Crates taken by `path` from outside the plugin, the core's and the SDK's, each under its own name.
function outsideCrates() {
  const args = ["metadata", "--format-version", "1", "--locked"];
  const out = spawnSync("cargo", args, { cwd: crate, encoding: "utf8", maxBuffer: 1 << 26 });
  if (out.status !== 0) throw new Error("cargo metadata failed");
  const local = JSON.parse(out.stdout).packages.filter((p) => p.source === null);
  return local
    .map((p) => ({ name: p.name, dir: dirname(p.manifest_path) }))
    .filter(({ dir }) => !dir.startsWith(`${root}/`));
}

// No local path may end up in the program. When several prefixes match, rustc takes the last.
function remaps() {
  const pairs = [
    [root, "."],
    [homedir(), "~"],
  ];
  for (const { name, dir } of outsideCrates()) pairs.push([dir, name], [realpathSync(dir), name]);
  return pairs.map(([from, to]) => `--remap-path-prefix=${from}=${to}`);
}

function cargo(args) {
  const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS: remaps().join("\x1f") };
  delete env.RUSTFLAGS;
  const options = { cwd: crate, env, stdio: "inherit" };
  if (spawnSync("cargo", [...args, "--release", "--locked"], options).status !== 0)
    throw new Error(`cargo ${args.join(" ")} failed`);
}

const output = process.env.CARGO_TARGET_DIR ?? join(crate, "target");
const built = (target, file = PROGRAM) => join(output, target, "release", file);

function place(from, platform) {
  mkdirSync(dirname(binary(platform)), { recursive: true });
  copyFileSync(from, binary(platform));
}

function linux() {
  cargo(["zigbuild", "--target", `${LINUX}.2.31`]);
  place(built(LINUX), "linux-x86_64");
}

function windows() {
  cargo(["zigbuild", "--target", WINDOWS]);
  place(built(WINDOWS, `${PROGRAM}.exe`), "windows-x86_64");
}

function mac() {
  for (const target of MAC) cargo(["build", "--target", target]);
  const dir = mkdtempSync(join(tmpdir(), "quicklayer-"));
  const out = join(dir, PROGRAM);
  const lipo = spawnSync(
    "lipo",
    ["-create", "-output", out, ...MAC.map((target) => built(target))],
    {
      stdio: "inherit",
    },
  );
  if (lipo.status !== 0) throw new Error("lipo failed");
  place(out, "macos-universal");
  rmSync(dir, { recursive: true, force: true });
}

const BUILDS = { "linux-x86_64": linux, "windows-x86_64": windows, "macos-universal": mac };

export function buildBackend(platforms = Object.keys(BUILDS)) {
  for (const platform of platforms) {
    if (!BUILDS[platform]) throw new Error(`no build for ${platform}`);
    BUILDS[platform]();
    console.log(`[ok] bin/${platform}/${fileOf(platform)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const asked = process.argv.slice(2);
  buildBackend(asked.length > 0 ? asked : undefined);
}

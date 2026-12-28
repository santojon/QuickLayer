#!/usr/bin/env node
// Clones and builds, beside the repository, every library package.json takes by `link:../<repo>`,
// and the ones those take in turn, from their `next` branch: the line these links are for. A
// folder already there, a clone or a link to one, is used as it is, and its own links are
// followed too.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BRANCH = "next";
const OWNERS = { steam: "open-gaming-tools", "game-criteria": "open-gaming-tools" };

const call = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });

export function linkedRepos(manifest) {
  const specs = Object.values({ ...manifest.dependencies, ...manifest.devDependencies });
  return specs.flatMap((spec) => /^link:\.\.\/([\w.-]+)$/.exec(spec)?.[1] ?? []);
}

function clone(repo, target) {
  const owner = OWNERS[repo] ?? "ShelvesLabs";
  const url = `https://github.com/${owner}/${repo}.git`;
  call("git", ["clone", "--depth=1", `--branch=${BRANCH}`, url, target]);
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: target,
    encoding: "utf8",
  }).trim();
  console.log(`${owner}/${repo} ${BRANCH} at ${commit}`);
}

function build(target) {
  call("pnpm", ["install", "--frozen-lockfile"], target);
  call("pnpm", ["build"], target);
}

const linksOf = (dir) =>
  linkedRepos(JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")));

function visit(repo, dir, steps, seen) {
  const target = path.resolve(dir, "..", repo);
  if (seen.has(target)) return;
  seen.add(target);
  const missing = !existsSync(target);
  if (missing) steps.clone(repo, target);
  prepare(target, steps, seen);
  if (missing) steps.build(target);
}

export function prepare(dir, steps = { clone, build }, seen = new Set()) {
  for (const repo of linksOf(dir)) visit(repo, dir, steps, seen);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) prepare(ROOT);

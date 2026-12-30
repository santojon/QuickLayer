#!/usr/bin/env node
// Clones and builds, beside the repository, every library package.json takes by `link:../<repo>`,
// and the ones those take in turn, from their `next` branch, the line these links are for, or the
// one SIBLINGS_BRANCH names. A folder already there, a clone or a link to one, is used as it is,
// and its own links are followed too. The repositories native/Cargo.toml takes crates from by
// `path` are cloned too, unbuilt: Cargo needs only their sources.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BRANCH = process.env.SIBLINGS_BRANCH || "next";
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
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: target, encoding: "utf8" });
  const commit = head.trim();
  console.log(`${owner}/${repo} ${BRANCH} at ${commit}`);
}

function build(target) {
  call("pnpm", ["install", "--frozen-lockfile"], target);
  call("pnpm", ["build"], target);
}

const manifestOf = (dir) => JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));

function visit(repo, dir, actions, seen) {
  const target = path.resolve(dir, "..", repo);
  if (seen.has(target)) return;
  seen.add(target);
  const missing = !existsSync(target);
  if (missing) actions.clone(repo, target);
  prepare(target, actions, seen);
  if (missing) actions.build(target);
}

export function prepare(dir, actions = { clone, build }, seen = new Set()) {
  for (const repo of linkedRepos(manifestOf(dir))) visit(repo, dir, actions, seen);
}

export function crateRepos(manifest) {
  const found = [...manifest.matchAll(/path = "\.\.\/\.\.\/([\w.-]+)\//g)];
  return [...new Set(found.map((match) => match[1]))];
}

export function prepareCrates(dir, actions = { clone }) {
  const manifest = path.join(dir, "native", "Cargo.toml");
  if (!existsSync(manifest)) return;
  for (const repo of crateRepos(readFileSync(manifest, "utf8"))) {
    const target = path.resolve(dir, "..", repo);
    if (!existsSync(target)) actions.clone(repo, target);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  prepare(ROOT);
  prepareCrates(ROOT);
}

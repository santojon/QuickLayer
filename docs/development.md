# Development Guide

## Prerequisites

- Node.js 26+ and pnpm 12+
- Python 3.11+ with `ruff` (`python3 -m pip install ruff`)
- For testing on hardware: a Steam Deck (or another device running Steam in
  Gaming Mode) with [Decky Loader](https://decky.xyz)

The `pnpm` scripts run Python through `scripts/py.mjs`, which uses the
repository's `.venv` when there is one and `python3` otherwise. To keep the
tools pinned to the repository:

```bash
python3 -m venv .venv
.venv/bin/pip install ruff
```

## Getting started

```bash
pnpm install
pnpm check
```

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | Production build: one ES module, `dist/index.js`, with the core, the UI library and the client reads bundled and React left to the client |
| `pnpm typecheck` | TypeScript over `src/`, `tests/` and `simulator/` |
| `pnpm lint` | Biome over the frontend, Ruff over the backend, the scripts and the Python tests |
| `pnpm format` | Biome's formatting, written in place (`pnpm format:check` only checks) |
| `pnpm test` | Vitest for the frontend, then unittest for the backend and the package |
| `pnpm package` | Packs the last `pnpm build` into `quicklayer-v<version>.zip` (see below) |
| `pnpm check` | `format:check`, `typecheck`, `lint` and `test`, in that order: what CI runs |

### The package

`pnpm package` refuses a missing or development build. It writes:

- `quicklayer-v<version>.zip`, holding one `quicklayer/` folder: `main.py`,
  `backend/`, `dist/index.js`, `plugin.json`, `package.json`, the panel's
  icon, the README, the license, `NOTICE.md` and `THIRD_PARTY_NOTICES`, the license and
  notices of every package the bundle carries;
- `quicklayer-v<version>.manifest.json`, every file of the zip with its origin
  and SHA-256;
- `quicklayer-v<version>.cdx.json`, the bundled packages as a CycloneDX bill of
  materials;
- `quicklayer-v<version>.sha256`, the sums of the three.

It then checks the zip against them, scans it for anything shaped like a
credential or personal data, and starts the packaged backend once to write a
value and read it back. Two runs over the same build give the same zip.

`node scripts/py.mjs scripts/package.py --verify [zip]` checks an existing zip
without rebuilding it, against the manifest beside it when there is one.

## Simulator

```bash
pnpm exec vite --config simulator/vite.config.ts
```

The simulator draws the panel and the statistics page in a browser, over one of
the core's scripted scenarios, with no loader and no Steam client: the history
lives in memory and the scenario's clock moves a minute every second. The
address picks the scenario, the speed and the language, as in
`http://localhost:5173/?scenario=busy-month&speed=10&lang=pt-BR`. The picker
shows a home folder in memory: export keeps the file there and also saves a
download, and import opens what this window saved. It reads the core's built
files, so build the core first when working on both.

## Code rules

- Biome formats and lints the TypeScript; every function stays at a cognitive
  complexity of 5 or less, with no explicit `any` and no import cycle.
- Ruff checks the Python with the same limit (`C901`, at most 5).
- Only `src/index.tsx` names the client's global object; the
  rest of `src/` is handed it, and Biome refuses `window` and `globalThis`
  there.
- Sessions, history, statistics and the shared views belong to the core. A
  change to them goes there; this repository binds and composes.

## Testing on a device

Build and pack, copy the zip to the device, and install it from Decky's
settings → Developer → Install from zip file. The backend logs to the loader's
journal; the frontend warns in the client's console under `QuickLayer`.

A development build can run on the device with the sessions of one of the
core's scenarios, to check the statistics and the history without playing:

```bash
QL_QA_SESSIONS=week-of-play pnpm exec vite build --mode development
```

That build keeps the history, the settings and the restore points in memory,
with the scenario's earlier sessions in place, and capture goes on over the
real client; nothing reaches the backend's files, and import and export are
off. Every other earlier run is played on a second account of the device, so
the statistics show something different for this account and for every
account.

Two more variables serve screenshots, alone or with the sessions:

```bash
QL_QA_NATIVE_SECTIONS=1 QL_QA_LOCALE=en-US pnpm exec vite build --mode development
```

`QL_QA_NATIVE_SECTIONS` keeps the settings in memory with the sections in the
client's Performance, Notifications and Quick Settings tabs turned on and
accepted; `QL_QA_LOCALE` draws the plugin in that language whatever the
client's, writing nothing. A production build ignores the three variables, and
the package refuses a build made with any of them. Build normally before
packing.

## CI and releases

`.github/workflows/ci.yml` runs on every pull request, on `main` and by hand:
`pnpm check`, `pnpm build` and `pnpm package`.

A release starts from a tag `v<version>` that matches `package.json`.
`.github/workflows/release.yml` checks the tag, runs the same three steps and
keeps the four files. A second job, with no install of its own, confirms the
zip is the one the first job made, attests the four files to this repository's
workflow and creates the GitHub release with them; a version with a `-` is
published as a pre-release.

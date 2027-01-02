# Development Guide

## Prerequisites

- Node.js 26+ and pnpm 12+
- Python 3.11+ with `ruff` (`python3 -m pip install ruff`)
- Rust (stable) for the compiled backend in `native/`, with
  [`cargo-zigbuild`](https://github.com/rust-cross/cargo-zigbuild) and zig for
  the Linux program on another system; Xcode's command line tools for the
  macOS one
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
node scripts/ci/siblings.mjs  # the libraries package.json links and the crates' repositories, beside this folder
pnpm install
pnpm check
```

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | Production build: one ES module, `dist/index.js`, with the core, the UI library and the client reads bundled and React left to the client |
| `pnpm typecheck` | TypeScript over `src/` and `tests/` |
| `pnpm lint` | Biome over the frontend, Ruff over the backend, the scripts and the Python tests |
| `pnpm format` | Biome's formatting, written in place (`pnpm format:check` only checks) |
| `pnpm test` | Vitest for the frontend, then unittest for the backend and the package |
| `pnpm build:backend [platform]` | The compiled backend for `linux-x86_64` (against glibc 2.31), `windows-x86_64` or `macos-universal`, all by default, into `bin/<platform>/`; no local path is left in it |
| `pnpm package` | Packs the last `pnpm build` and the Linux and Windows programs into `quicklayer-v<version>.zip` (see below) |
| `pnpm check` | `format:check`, `typecheck`, `lint` and `test`, in that order: what CI runs |

### The package

`pnpm package` refuses a missing or development build, and names the program
that is missing when one of the two is. It writes:

- `quicklayer-v<version>.zip`, holding one `quicklayer/` folder: `main.py`,
  `backend/`, `bin/linux-x86_64/quicklayer-backend` and
  `bin/windows-x86_64/quicklayer-backend.exe` with
  `bin/THIRD_PARTY_NOTICES.md`, the licenses of the crates in them,
  `dist/index.js`, `plugin.json`, `package.json`, the panel's icon, the README,
  the license, `NOTICE.md` and `THIRD_PARTY_NOTICES`, the license and notices of
  every package the bundle carries;
- `quicklayer-v<version>.manifest.json`, every file of the zip with its origin
  and SHA-256;
- `quicklayer-v<version>.cdx.json`, the bundled packages as a CycloneDX bill of
  materials;
- `quicklayer-v<version>.sha256`, the sums of the three.

It then checks the zip against them, scans it for anything shaped like a
credential or personal data, and, on Linux and Windows, starts the packaged
backend once to write a value and read it back. Two runs over the same build give the same zip.

`node scripts/py.mjs scripts/package.py --verify [zip]` checks an existing zip
without rebuilding it, against the manifest beside it when there is one.

## Code rules

- Biome formats and lints the TypeScript; every function stays at a cognitive
  complexity of 15 or less, with no explicit `any` and no import cycle.
- Ruff checks the Python with the same limit (`C901`, at most 15).
- `native/` builds and tests with Cargo against its `Cargo.lock`
  (`cargo test --locked`, `cargo clippy --all-targets --locked`), with
  Clippy's `cognitive_complexity` at 15; `cargo deny check` covers its licenses
  and advisories, and `THIRD_PARTY_NOTICES.md` there is written by
  `cargo about` and checked in CI.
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
client's Performance and Quick Settings tabs turned on and accepted;
`QL_QA_LOCALE` draws the plugin in that language whatever the client's, writing
nothing.

A fourth variable tells what the plugin takes from the loader's UI library:

```bash
QL_QA_LIBRARY_ACCESS=count pnpm exec vite build --mode development
```

That build counts each read of the library, by capability and by member, and
answers the count as JSON from `__QUICKLAYER_QA__.libraryAccess()` in the
client's console. With `deny` every read is an error named
`LibraryAccessDenied`, so the plugin does not start; with
`deny:<capability>,...` only the capabilities listed are refused and the rest
is counted. The library itself stays as it is, and each member comes out as
the library holds it. The capabilities, and the members of each, are in
`src/library-access.ts`. The sessions stay in memory as with `QL_QA_SESSIONS`,
on `week-of-play` when that variable names no scenario. The update check is
off in that build, so `__QUICKLAYER_QA__.notice()` shows its notice, on the
toaster every notice takes, and answers whether one was lent.

A fifth variable opens the panel in QuickLayer's own tab, alone or with any of
the others:

```bash
QL_QA_OWN_TAB=1 pnpm exec vite build --mode development
```

That build keeps only the settings in memory, with the own tab turned on. The
history, the restore points and the panel's folder are still written; add
`QL_QA_SESSIONS` to keep them in memory too.

A sixth variable compares the looks of the cards' panel on the device:

```bash
QL_QA_PANEL=native-surface pnpm exec vite build --mode development
```

That build draws the cards as the panel and puts a **Panel test** section on
top of QuickLayer's own panel, which changes the look at once: native or clean,
over one surface or without it, with the header or not, below the client's
status bar or over it, and wide. The variable's words, separated by commas, are
the look it starts with: `native-surface`, `native-cards`, `clean-surface` or
`clean`, then `wide`, `headless` and `over-bar`. It reads the settings saved on
the device and keeps every change to them in memory, with the update check off.
The history is the device's own and goes on being written; add
`QL_QA_SESSIONS` for a sample one in memory.

A production build ignores the six variables, and the package refuses a build
made with any of them. Build normally before packing.

## CI and releases

`.github/workflows/ci.yml` runs on every pull request, on `main` and by hand:
`pnpm check`, `pnpm build` and `pnpm package`.

The Prepare release workflow, started by hand from the branch to release, writes
the CHANGELOG section and sets the version. Then it opens a release pull request
with the organization's GitHub App, so its checks run like any other pull
request's. Once it is merged and CI passes on the merge commit, CI tags that
commit.

A release starts from a tag `v<version>` that matches `package.json`, on the
merge commit of a release pull request whose check passed; any other tag
publishes nothing. `.github/workflows/release.yml` checks the tag, runs the same
three steps and sums the four files. A second job, with no install of its own,
takes only the files with those sums, attests them to this repository's
workflow, verifies the attestations and uploads them to a draft release, which
is published once the uploaded files are the attested ones; a version with a
`-` is published as a pre-release.

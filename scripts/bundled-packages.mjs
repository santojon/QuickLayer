// A build step that writes dist/packages.json: each package whose files the bundle carries, by the
// package.json nearest each of its modules, with its version and licence. The package's check reads
// it, so a package the bundle pulls in through another one is listed and checked like the rest.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const FILE = "packages.json";

function readPackage(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  } catch {
    return undefined;
  }
}

// A folder's package is the first package.json with a name above it.
function packageAt(folder, known) {
  if (known.has(folder)) return known.get(folder);
  const own = readPackage(folder);
  const parent = dirname(folder);
  const found = own?.name ? own : parent === folder ? null : packageAt(parent, known);
  known.set(folder, found);
  return found;
}

const isFile = (id) => !id.startsWith("\0") && id.startsWith("/");

function packagesOf(ids, project) {
  const known = new Map();
  const found = new Map();
  for (const id of ids.filter(isFile)) {
    const p = packageAt(dirname(id.split("?")[0]), known);
    if (p && p.name !== project)
      found.set(p.name, { name: p.name, version: p.version, license: p.license ?? "" });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const chunkIds = (bundle) =>
  Object.values(bundle).flatMap((out) => (out.type === "chunk" ? Object.keys(out.modules) : []));

/** The plugin, for a project whose own package is named `project`. */
export function bundledPackages(project) {
  return {
    name: "bundled-packages",
    generateBundle(_options, bundle) {
      const listed = packagesOf(chunkIds(bundle), project);
      this.emitFile({
        type: "asset",
        fileName: FILE,
        source: `${JSON.stringify(listed, null, 2)}\n`,
      });
    },
  };
}

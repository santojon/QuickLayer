import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  cloneArgs,
  crateRepos,
  linkedRepos,
  prepare,
  prepareCrates,
} from "../scripts/ci/siblings.mjs";

let root = "";

function repo(name, links = []) {
  const dependencies = Object.fromEntries(links.map((link) => [`@x/${link}`, `link:../${link}`]));
  mkdirSync(path.join(root, name), { recursive: true });
  writeFileSync(path.join(root, name, "package.json"), JSON.stringify({ dependencies }));
}

// Clones by writing the repository with the links each one has upstream.
function fakeActions(upstream) {
  const done = [];
  return {
    done,
    clone: (name) => {
      repo(name, upstream[name]);
      done.push(`clone ${name}`);
    },
    build: (target) => done.push(`build ${target.split("/").pop()}`),
  };
}

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("linked libraries", () => {
  it("names the sibling repositories package.json links to", () => {
    const manifest = {
      dependencies: { "@deck-shelves/core": "link:../deck-shelves-core", react: "19.3.1" },
      devDependencies: { "@shelveslabs/ui": "link:../ui", vitest: "^5.1.0" },
    };
    expect(linkedRepos(manifest)).toEqual(["deck-shelves-core", "ui"]);
  });

  it("names none for packages from the registry or links outside the parent folder", () => {
    const manifest = { dependencies: { a: "1.0.0", b: "link:../../elsewhere/b", c: "file:../c" } };
    expect(linkedRepos(manifest)).toEqual([]);
  });

  it("clones what is missing and builds each one after the libraries it links", () => {
    root = mkdtempSync(path.join(tmpdir(), "siblings-"));
    repo("edition", ["core", "ui"]);
    const fake = fakeActions({ core: ["ui", "data"], ui: [], data: [] });
    prepare(path.join(root, "edition"), fake);
    expect(fake.done).toEqual([
      ...["clone core", "clone ui", "build ui"],
      ...["clone data", "build data", "build core"],
    ]);
  });

  it("follows the links of a folder already there and leaves that folder unbuilt", () => {
    root = mkdtempSync(path.join(tmpdir(), "siblings-"));
    repo("edition", ["core"]);
    repo("core", ["data"]);
    const fake = fakeActions({ data: [] });
    prepare(path.join(root, "edition"), fake);
    expect(fake.done).toEqual(["clone data", "build data"]);
  });

  it("names the sibling repositories the crates come from by path", () => {
    const manifest = [
      'core = { path = "../../quicklayer-core/native" }',
      'sdk = { version = "0.1.0", path = "../../plugin-sdk/backend-sdk/rust" }',
      'own = { path = "../shared" }',
      'more = { path = "../../plugin-sdk/other" }',
    ].join("\n");
    expect(crateRepos(manifest)).toEqual(["quicklayer-core", "plugin-sdk"]);
  });

  it("clones the crates' repositories that are missing and builds none", () => {
    root = mkdtempSync(path.join(tmpdir(), "siblings-"));
    repo("edition");
    repo("quicklayer-core");
    mkdirSync(path.join(root, "edition", "native"));
    const crates =
      'a = { path = "../../quicklayer-core/native" }\nb = { path = "../../plugin-sdk/x" }';
    writeFileSync(path.join(root, "edition", "native", "Cargo.toml"), crates);
    const fake = fakeActions({});
    prepareCrates(path.join(root, "edition"), fake);
    expect(fake.done).toEqual(["clone plugin-sdk"]);
  });

  it("clones what a cloned crate takes through its linked packages, and nothing else it links", () => {
    root = mkdtempSync(path.join(tmpdir(), "siblings-"));
    const crate = (name, manifest) => {
      mkdirSync(path.join(root, name, "native"), { recursive: true });
      writeFileSync(path.join(root, name, "native", "Cargo.toml"), manifest);
    };
    repo("edition");
    crate("edition", 'core = { path = "../../core/native" }');
    const fake = fakeActions({ core: ["engine", "ui"], engine: [] });
    const clone = (name, target) => {
      fake.clone(name, target);
      if (name === "core") crate(name, 'a = { path = "../node_modules/@x/engine/native" }');
    };
    prepareCrates(path.join(root, "edition"), { clone });
    expect(fake.done).toEqual(["clone core", "clone engine"]);
  });
});

describe("the clone", () => {
  const url = "https://github.com/ShelvesLabs/plugin-sdk.git";

  it("sends the token as a header and never in the address", () => {
    const args = cloneArgs(url, "/w/plugin-sdk", "t0k");
    const basic = Buffer.from("x-access-token:t0k").toString("base64");
    expect(args.slice(0, 2)).toEqual(["-c", `http.extraHeader=Authorization: basic ${basic}`]);
    expect(args.join(" ")).not.toContain("t0k");
  });

  it("clones without a header when there is no token", () => {
    expect(cloneArgs(url, "/w/plugin-sdk", "")[0]).toBe("clone");
  });
});

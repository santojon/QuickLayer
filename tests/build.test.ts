// @vitest-environment node
import { build } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIBRARY } from "../src/loader";
import { memberOf, textOf } from "../src/shape";

// What only a build that counts the library's reads carries: the warning it starts with, where its
// count is read, the error of a refused read and a capability's name.
const COUNT = ["QA library access", "__QUICKLAYER_QA__", "LibraryAccessDenied", "menus-modals"];
// The name a counting build shows the update notice under, whatever quotes the bundle takes.
const NOTICE = /["'`]notice["'`]/;
const OWN_TAB = "QA settings in memory: the own tab on";
const PANEL = ["QA settings in memory: the panel's looks", "Panel test", "native-surface"];

async function bundleOf(mode: string) {
  const built = await build({ mode, logLevel: "silent", build: { write: false } });
  const chunks = [built].flat().flatMap((out) => memberOf(out, "output") as unknown[]);
  return chunks.map((chunk) => textOf(memberOf(chunk, "code")) ?? "").join("");
}

const timesIn = (code: string, text: string) => code.split(text).length - 1;

afterEach(() => vi.unstubAllEnvs());

describe("the bundle", { timeout: 60_000 }, () => {
  it("of a production build leaves the QA code out, variables or not", async () => {
    vi.stubEnv("QL_QA_LIBRARY_ACCESS", "deny");
    vi.stubEnv("QL_QA_OWN_TAB", "1");
    vi.stubEnv("QL_QA_PANEL", "clean");
    const code = await bundleOf("production");
    for (const mark of [...COUNT, OWN_TAB, ...PANEL]) expect(timesIn(code, mark), mark).toBe(0);
    expect(code).not.toMatch(NOTICE);
    expect(code).not.toContain("QL_QA_");
  });

  it("names each global of the loader's library once", async () => {
    const code = await bundleOf("production");
    for (const name of LIBRARY) expect(timesIn(code, name), name).toBe(1);
  });

  it("of a development build made with the variable carries the count", async () => {
    vi.stubEnv("QL_QA_LIBRARY_ACCESS", "count");
    const code = await bundleOf("development");
    for (const mark of COUNT) expect(timesIn(code, mark), mark).toBeGreaterThan(0);
    expect(code).toMatch(NOTICE);
    expect(code).toContain("QA sessions in memory");
    expect(code).not.toContain(OWN_TAB);
  });

  it("of a development build made with the own tab on carries the switch", async () => {
    vi.stubEnv("QL_QA_OWN_TAB", "1");
    const code = await bundleOf("development");
    expect(timesIn(code, OWN_TAB)).toBe(1);
  });

  it("of a development build that compares the panel's looks carries their section", async () => {
    vi.stubEnv("QL_QA_PANEL", "clean");
    const code = await bundleOf("development");
    for (const mark of PANEL) expect(timesIn(code, mark), mark).toBeGreaterThan(0);
    expect(code).not.toContain("QA sessions in memory");
  });
});

import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import about from "./package.json";
import { bundledPackages } from "./scripts/bundled-packages.mjs";

// A development build may take QL_QA_SESSIONS, a scenario of the core's, for sessions in memory;
// QL_QA_NATIVE_SECTIONS, for the sections in the client's tabs on; QL_QA_OWN_TAB, for the own tab
// on; QL_QA_LOCALE, a language tag; QL_QA_LIBRARY_ACCESS, to count or refuse the reads of the
// loader's library; and QL_QA_PANEL, to compare the looks of the cards' panel.
const qa = (mode: string, name: string) =>
  mode === "development" ? (process.env[name] ?? "") : "";

// A build that counts the library's reads keeps its sessions in memory too, so it writes nothing.
const sessions = (mode: string) =>
  qa(mode, "QL_QA_SESSIONS") || (qa(mode, "QL_QA_LIBRARY_ACCESS") && "week-of-play");

// One ES module the loader imports. React is the client's: the plugin and the packages it bundles
// draw through the UI library's stand-in, bound to it at each load.
export default defineConfig(({ mode }) => ({
  plugins: [react({ jsxRuntime: "automatic" }), bundledPackages(about.name)],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __QL_QA__: JSON.stringify(sessions(mode)),
    __QL_QA_NATIVE__: JSON.stringify(qa(mode, "QL_QA_NATIVE_SECTIONS") !== ""),
    __QL_QA_OWN_TAB__: JSON.stringify(qa(mode, "QL_QA_OWN_TAB") !== ""),
    __QL_QA_LOCALE__: JSON.stringify(qa(mode, "QL_QA_LOCALE")),
    __QL_QA_LIBRARY_ACCESS__: JSON.stringify(qa(mode, "QL_QA_LIBRARY_ACCESS")),
    __QL_QA_PANEL__: JSON.stringify(qa(mode, "QL_QA_PANEL")),
  },
  resolve: {
    alias: [
      { find: /^react$/, replacement: "@shelveslabs/ui/host-react" },
      { find: /^react\/jsx-runtime$/, replacement: "@shelveslabs/ui/host-react/jsx-runtime" },
    ],
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    minify: true,
    lib: { entry: fileURLToPath(new URL("src/index.tsx", import.meta.url)), formats: ["es"] },
    rollupOptions: { output: { entryFileNames: "index.js", inlineDynamicImports: true } },
  },
}));

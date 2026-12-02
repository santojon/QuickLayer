import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const shim = (name: string) => fileURLToPath(new URL(`src/shims/${name}`, import.meta.url));

// A development build may take QL_QA_SESSIONS, a scenario of the core's, for sessions in memory.
const sessions = (mode: string) =>
  mode === "development" ? (process.env.QL_QA_SESSIONS ?? "") : "";

// One ES module the loader imports. React is the client's: the plugin and the packages it bundles
// draw through the shims.
export default defineConfig(({ mode }) => ({
  plugins: [react({ jsxRuntime: "automatic" })],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __QL_QA__: JSON.stringify(sessions(mode)),
  },
  resolve: {
    alias: [
      { find: /^react$/, replacement: shim("react.ts") },
      { find: /^react\/jsx-runtime$/, replacement: shim("jsx-runtime.ts") },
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

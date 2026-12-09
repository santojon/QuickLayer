import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The panel and the page in a browser, on the React the project installs: the plugin's own build
// draws with the client's.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react({ jsxRuntime: "automatic" })],
  resolve: { dedupe: ["react", "react-dom"] },
  build: { outDir: "../.simulator", emptyOutDir: true },
});

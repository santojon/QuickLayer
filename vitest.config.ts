import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __QL_QA__: JSON.stringify(""),
    __QL_QA_NATIVE__: JSON.stringify(false),
    __QL_QA_OWN_TAB__: JSON.stringify(false),
    __QL_QA_LOCALE__: JSON.stringify(""),
  },
  // The linked packages would otherwise load their own copies of React.
  resolve: { dedupe: ["react", "react-dom"] },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx,mjs}"],
    setupFiles: ["tests/prepare.ts"],
    server: { deps: { inline: ["@shelveslabs/ui", "@shelveslabs/quicklayer-core"] } },
  },
});

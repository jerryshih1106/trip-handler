import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Single root test run. Workspace packages are aliased to their `src` entry so
 * tests run without a prior `pnpm build` (there is no compiled `dist` in CI's
 * first stage). Vite resolves `./x.js` specifiers to `./x.ts` automatically.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@wayfare/contracts": r("./packages/contracts/src/index.ts"),
      "@wayfare/integrations": r("./packages/integrations/src/index.ts"),
      "@wayfare/rules": r("./packages/rules/src/index.ts"),
      "@wayfare/planning": r("./packages/planning/src/index.ts"),
      "@wayfare/db": r("./db/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "apps/api/test/**/*.test.ts",
    ],
    environment: "node",
  },
});

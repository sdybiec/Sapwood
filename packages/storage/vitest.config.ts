import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the sources of the core and of the XMI package, which reads Tessera's
// partitions in the tests, so they need no build.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@emf-sapwood/xmi": fileURLToPath(new URL("../xmi/src/index.ts", import.meta.url)),
    },
  },
});

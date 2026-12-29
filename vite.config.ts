import { createHash } from "node:crypto";
import path from "node:path";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { imagesOptimizer } from "@vinext/cloudflare/images/images-optimizer";
import { responseStoreAdapter } from "@vinext/cloudflare/cache/response-store-adapter";
import vinext from "vinext";
import { patchCssModules } from "vite-css-modules";

export default defineConfig({
  plugins: [
    patchCssModules({ exportMode: "default" }),
    vinext({
      cache: responseStoreAdapter({
        mode: "self-contained",
        // Coalesce cache invalidations to stay within the account's shared
        // Cloudflare Free-tier edge-purge budget.
        purgeBatchWindow: 60,
      }),
      images: { optimizer: imagesOptimizer() },
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
  css: {
    modules: {
      generateScopedName(name: string, filename: string) {
        const relativePath = path
          .relative(import.meta.dirname, filename.replace(/\?.*$/, ""))
          .replaceAll("\\", "/");
        const hash = createHash("sha256")
          .update(relativePath)
          .digest("hex")
          .slice(0, 7);
        return `_${name}_${hash}`;
      },
    },
  },
});

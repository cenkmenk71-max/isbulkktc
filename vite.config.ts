import { createHash } from "node:crypto";
import path from "node:path";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { imagesOptimizer } from "@vinext/cloudflare/images/images-optimizer";
import { kvDataAdapter } from "@vinext/cloudflare/cache/kv-data-adapter";
import vinext from "vinext";
import { patchCssModules } from "vite-css-modules";

export default defineConfig({
  plugins: [
    patchCssModules({ exportMode: "default" }),
    vinext({
      // Keep session-bearing HTML out of shared edge caches. Only Next's
      // explicit data cache (including unstable_cache) is shared via Free KV.
      // Namespace prefixes also isolate QA and Production if the binding is reused.
      cache: {
        data: kvDataAdapter({
          appPrefix:
            process.env.BUILD_ENVIRONMENT === "production"
              ? "isbulkktc-prod"
              : "isbulkktc-qa",
          ttlSeconds: 86400,
        }),
      },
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

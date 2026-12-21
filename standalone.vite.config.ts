import { resolve } from "node:path"
import { defineConfig } from "vite"
import solid from "vite-plugin-solid"

export default defineConfig({
  root: "standalone",
  plugins: [solid()],
  build: {
    emptyOutDir: true,
    outDir: resolve(import.meta.dirname, "dist/standalone"),
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})

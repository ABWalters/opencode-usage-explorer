import { defineConfig } from "vite"
import solid from "vite-plugin-solid"

export default defineConfig({
  plugins: [solid()],
  build: {
    emptyOutDir: false,
    lib: {
      entry: "src/gui/rune-app.tsx",
      name: "UsageExplorer",
      formats: ["iife"],
      fileName: () => "usage.raw.js",
    },
    outDir: "gui",
    minify: true,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})

import { gui } from "@opencode/plugin/gui/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [gui({ entry: "gui.tsx", outFile: "gui-experimental.cjs" })],
})

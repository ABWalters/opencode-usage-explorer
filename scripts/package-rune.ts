import { readFile, writeFile, unlink } from "node:fs/promises"

const script = await readFile("gui/usage.raw.js", "utf8")
await writeFile("gui/bundle.js", `module.exports = ${JSON.stringify(script)}\n`)
await unlink("gui/usage.raw.js")

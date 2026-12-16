// The suite reads local days; pin them to UTC so a bare `bun test` agrees with `pnpm test`.
process.env.TZ = "UTC"

import { serve } from "../src/server/db/serve.ts"

// A Worker entry with readers that misbehave, for the client's tests.
serve({
  echo: (_db, input) => input,
  count: (db) => (db.query("SELECT count(*) AS n FROM session_v2").get() as { n: number }).n,
  broken: (db) => db.query("SELECT nope FROM session_v2").all(),
  crash: () => {
    setTimeout(() => {
      throw new Error("worker blew up")
    }, 0)
    return new Promise(() => {})
  },
  hang: () => new Promise(() => {}),
})

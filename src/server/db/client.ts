import { Worker } from "node:worker_threads"
import { DbError, fromWire } from "./errors.ts"
import type { Request, Response } from "./serve.ts"

type DbClientOptions = {
  /** The database to read; resolved on every call. */
  path: () => string
  /** A Worker entry other than `worker.ts` (a test hook). */
  workerUrl?: URL
  /** Longest one call may take before it fails and its Worker is restarted. */
  timeoutMs?: number
}

type DbClient = {
  call<T>(name: string, input?: unknown): Promise<T>
  close(): void
}

type Pending = {
  resolve(v: unknown): void
  reject(e: Error): void
  timer: ReturnType<typeof setTimeout>
}

/**
 * The main-thread side: sends each read to the Worker with an id and a timeout, and settles it with
 * the answer, the reader's error, a timeout or a crash. It never hangs: a crash fails every call in
 * flight, and the next call starts a fresh Worker. The database is read off the main thread, so a
 * slow query blocks no one else.
 */
export function createDbClient(opts: DbClientOptions): DbClient {
  const url = opts.workerUrl ?? new URL("./worker.ts", import.meta.url)
  const timeoutMs = opts.timeoutMs ?? 20_000
  let worker: Worker | undefined
  let next = 0
  const pending = new Map<number, Pending>()

  const failAll = (error: DbError) => {
    for (const p of pending.values()) {
      clearTimeout(p.timer)
      p.reject(error)
    }
    pending.clear()
  }
  const retire = (w: Worker) => {
    if (worker === w) {
      worker = undefined
    }
    failAll(new DbError("worker-crashed", "The usage database reader was restarted"))
    void w.terminate()
  }
  const start = (): Worker => {
    const w = new Worker(url)
    w.unref()
    w.on("message", (res: Response) => {
      const p = pending.get(res.id)
      if (!p) {
        return
      }
      pending.delete(res.id)
      clearTimeout(p.timer)
      if (res.error) {
        p.reject(fromWire(res.error))
      } else {
        p.resolve(res.value)
      }
    })
    const lost = (why: string) => {
      if (worker !== w) {
        return
      } // already replaced: its calls were settled then
      worker = undefined
      failAll(new DbError("worker-crashed", `The usage database reader stopped: ${why}`))
    }
    w.on("error", (e) => lost(e instanceof Error ? e.message : String(e)))
    w.on("exit", (code) => lost(`exit code ${code}`))
    return w
  }
  return {
    call: <T>(name: string, input?: unknown) =>
      new Promise<T>((resolve, reject) => {
        const id = ++next
        let w: Worker
        try {
          w = worker ??= start()
        } catch (error) {
          reject(new DbError("worker-crashed", `Could not start the reader: ${error}`))
          return
        }
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new DbError("timeout", `Reading usage took longer than ${timeoutMs} ms`))
          // A query that overran keeps the Worker busy: drop it so the next call starts fresh.
          retire(w)
        }, timeoutMs)
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
        w.postMessage({ id, name, path: opts.path(), input } satisfies Request)
      }),
    close: () => {
      if (worker) {
        retire(worker)
      }
    },
  }
}

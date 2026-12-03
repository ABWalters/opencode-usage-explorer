import { BUDGET_MS } from "../../pacing.ts"
import { openReadonly } from "../database.ts"
import {
  type ChunkTrace,
  chunkLine,
  log,
  runLine,
  type SliceSample,
  sliceLine,
  summarize,
} from "./profile.ts"
import { openStore } from "./store.ts"
import { indexRollup } from "./sync.ts"

export type IndexJob = {
  /** OpenCode's database, read-only. */
  sourcePath: string
  /** The rollup file this job fills. */
  rollupPath: string
  /** The server's clock; read per slice so the hot window keeps moving. */
  now: () => number
  /** Work per slice (test hook). */
  sliceMs?: number
  /** Pause between slices, so requests run in between (test hook). */
  yieldMs?: number
}

/** Rollup files with an indexer running in this process: one indexer per file. */
const running = new Set<string>()

/**
 * Starts the background back-fill of `job.rollupPath` unless one already runs in this process. It
 * runs newest-first until the rollup is complete, a slice at a time, then stops; the next request
 * that finds the rollup behind starts it again. Two processes on one file converge through the
 * rollup's own write check (see `commit`).
 */
export function startIndexer(job: IndexJob): void {
  if (running.has(job.rollupPath)) return
  running.add(job.rollupPath)
  schedule(job, [], 0)
}

export function indexing(rollupPath: string): boolean {
  return running.has(rollupPath)
}

/** `samples` collects this run's slices, for the summary line at its end. */
function schedule(job: IndexJob, samples: SliceSample[], delay: number) {
  setTimeout(() => slice(job, samples), delay).unref?.()
}

function slice(job: IndexJob, samples: SliceSample[]) {
  const budgetMs = job.sliceMs ?? BUDGET_MS
  const chunks: ChunkTrace[] = []
  let more = false
  let failed = false
  const t0 = performance.now()
  try {
    const src = openReadonly(job.sourcePath)
    const db = openStore(job.rollupPath)
    try {
      more = !indexRollup(src, db, job.now(), { budgetMs, trace: (c) => chunks.push(c) })
    } finally {
      db.close()
      src.close()
    }
  } catch {
    // The source or the file is unusable: stop. The next request that finds the rollup behind
    // starts the indexer again, and the request path's own handling reports the failure.
    more = false
    failed = true
  }
  const ms = performance.now() - t0
  const messages = chunks.reduce((t, c) => t + c.messages, 0)
  samples.push({ ms, messages })
  log.debug(sliceLine(ms, messages, budgetMs, chunks.length))
  for (const c of chunks) log.debug(chunkLine(c))
  if (more) {
    schedule(job, samples, job.yieldMs ?? 0)
  } else {
    running.delete(job.rollupPath)
    log.info(runLine(summarize(samples), failed))
  }
}

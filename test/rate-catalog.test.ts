import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createRateCatalog } from "../src/server/rate-catalog.ts"
import { withTempDir } from "./tmp-kit.ts"

const { dir, cleanup } = withTempDir("models-dev-rate-catalog-")
afterAll(cleanup)

const T0 = Date.UTC(2026, 11, 18)
const rate = (input: number) => ({ text: { input: { price: input } } })
const shard = {
  id: "openai",
  models: {
    unfamiliar: { id: "unfamiliar", cost: rate(2) },
    "warm-addition": { id: "warm-addition", cost: rate(3) },
  },
}

function reply(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers })
}

describe("OpenAI provider rate cache", () => {
  test("projects warm and cold IDs, revalidates, coalesces, and serves only stale covered data", async () => {
    const cacheDir = join(dir, "provider-cache")
    let time = T0
    let calls = 0
    let fail = false
    let release!: (response: Response) => void
    let started!: () => void
    let waitForResponse: Promise<Response> | undefined
    const catalog = createRateCatalog({
      cacheDir,
      now: () => time,
      fetch: (async (_input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]) => {
        calls++
        expect(String(_input)).toBe("https://models.dev/experimental/v2.0/providers/openai.json")
        expect(init).toMatchObject({ method: "GET", credentials: "omit", redirect: "manual" })
        expect(new Headers(init?.headers).get("authorization")).toBeNull()
        if (fail) {
          throw new Error("offline")
        }
        if (calls === 1) {
          return reply(shard, 200, { etag: '"rates-1"' })
        }
        if (calls === 2) {
          expect(new Headers(init?.headers).get("if-none-match")).toBe('"rates-1"')
          return reply(undefined, 304)
        }
        if (calls === 3) {
          expect(new Headers(init?.headers).get("if-none-match")).toBe('"rates-1"')
        }
        if (!waitForResponse) {
          waitForResponse = new Promise<Response>((resolve) => {
            release = resolve
          })
          started()
        }
        return waitForResponse
      }) as unknown as typeof fetch,
    })

    const first = await catalog.get(["unfamiliar"])
    expect(first).toMatchObject({ available: true, models: { unfamiliar: rate(2) } })
    expect(readdirSync(cacheDir)).toEqual(["openai-v3.json"])
    const saved = JSON.parse(readFileSync(join(cacheDir, "openai-v3.json"), "utf8"))
    expect(saved).toMatchObject({
      version: 3,
      providerId: "openai",
      models: { unfamiliar: rate(2) },
    })
    expect(Object.keys(saved.models)).toEqual(["unfamiliar"])
    expect(Object.hasOwn(saved, "complete")).toBe(false)

    // The full warm generation includes requested exact IDs only on disk, but
    // can answer another discovered ID without another provider request.
    expect((await catalog.get(["warm-addition"])).models["warm-addition"]).toEqual(rate(3))
    expect(calls).toBe(1)

    time += 24 * 60 * 60 * 1000
    expect(await catalog.get(["unfamiliar"])).toMatchObject({
      fetchedAt: T0,
      checkedAt: time,
      stale: false,
    })
    expect(calls).toBe(2)

    // The complete provider snapshot knows IDs that were not present too.
    expect(await catalog.get(["new-cold-id"])).toMatchObject({
      available: true,
      models: { "new-cold-id": null },
    })
    expect(calls).toBe(2)

    time += 24 * 60 * 60 * 1000
    const wait = new Promise<void>((resolve) => {
      started = resolve
    })
    const one = catalog.get(["coalesced-id"])
    const two = catalog.get(["second-coalesced-id"])
    await wait
    expect(calls).toBe(3)
    release(
      reply({
        id: "openai",
        models: {
          ...shard.models,
          "coalesced-id": { id: "coalesced-id", cost: rate(11) },
          "second-coalesced-id": {
            id: "second-coalesced-id",
            cost: rate(12),
          },
        },
      }),
    )
    expect(await one).toMatchObject({ models: { "coalesced-id": rate(11) } })
    expect(await two).toMatchObject({
      models: { "second-coalesced-id": rate(12) },
    })
    expect(calls).toBe(3)

    const staleDate = time
    time += 24 * 60 * 60 * 1000
    fail = true
    const stale = await catalog.get(["unfamiliar"])
    expect(stale).toMatchObject({
      available: true,
      fetchedAt: staleDate,
      stale: true,
      models: { unfamiliar: rate(2) },
    })
    expect(await catalog.get(["never-covered"])).toMatchObject({
      available: true,
      models: { "never-covered": null },
    })

    // A body that streams beyond the real decoded-byte cap falls back only to
    // the covered stale ID; it does not refresh its source date.
    time += 60 * 1000 + 1
    const oversizedCatalog = createRateCatalog({
      cacheDir,
      now: () => time,
      fetch: (async () => {
        const chunk = new Uint8Array(600 * 1024)
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(chunk)
              controller.enqueue(chunk)
              controller.close()
            },
          }),
        )
      }) as unknown as typeof fetch,
    })
    expect(await oversizedCatalog.get(["unfamiliar"])).toMatchObject({
      available: true,
      fetchedAt: staleDate,
      stale: true,
      models: { unfamiliar: rate(2) },
    })

    const oversizedDiskDir = join(dir, "oversized-disk")
    mkdirSync(oversizedDiskDir, { recursive: true })
    writeFileSync(
      join(oversizedDiskDir, "openai-v3.json"),
      JSON.stringify({
        version: 3,
        providerId: "openai",
        models: { "disk-id": rate(2) },
        fetchedAt: T0,
        checkedAt: T0,
      }).padEnd(1024 * 1024 + 1, " "),
    )
    let diskFetches = 0
    const oversizedDiskCatalog = createRateCatalog({
      cacheDir: oversizedDiskDir,
      now: () => T0,
      fetch: (async () => {
        diskFetches++
        throw new Error("offline")
      }) as unknown as typeof fetch,
    })
    expect(await oversizedDiskCatalog.get(["disk-id"])).toMatchObject({
      available: false,
      models: {},
    })
    expect(diskFetches).toBe(1)
  })

  test("resolves selections beyond retention and evicts exact IDs deterministically", async () => {
    const cacheDir = join(dir, "retention-bound")
    const ids = Array.from({ length: 257 }, (_, index) => `model-${String(index).padStart(3, "0")}`)
    const models = Object.fromEntries(ids.map((id) => [id, { id, cost: rate(1) }]))
    let calls = 0
    const catalog = createRateCatalog({
      cacheDir,
      now: () => T0,
      fetch: (async () => {
        calls++
        return reply({ id: "openai", models })
      }) as unknown as typeof fetch,
    })
    const result = await catalog.get(ids)
    expect(result.available).toBe(true)
    expect(Object.keys(result.models)).toHaveLength(ids.length)
    expect(result.models[ids.at(-1)!]).toEqual(rate(1))
    expect(calls).toBe(1)

    const cached = JSON.parse(readFileSync(join(cacheDir, "openai-v3.json"), "utf8"))
    expect(Object.keys(cached.models)).toHaveLength(256)
  })

  test("retries once unconditionally when a 304 cannot cover a cold ID", async () => {
    const cacheDir = join(dir, "incomplete-etag")
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(
      join(cacheDir, "openai-v3.json"),
      JSON.stringify({
        version: 3,
        providerId: "openai",
        models: { known: rate(1) },
        etag: '"cached"',
        fetchedAt: T0,
        checkedAt: T0,
      }),
    )
    let calls = 0
    let release!: (response: Response) => void
    let started!: () => void
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve
    })
    const firstResponse = new Promise<Response>((resolve) => {
      release = resolve
    })
    const catalog = createRateCatalog({
      cacheDir,
      now: () => T0 + 24 * 60 * 60 * 1000,
      fetch: (async (_input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]) => {
        calls++
        if (calls === 1) {
          expect(new Headers(init?.headers).get("if-none-match")).toBe('"cached"')
          started()
          return firstResponse
        }
        expect(new Headers(init?.headers).get("if-none-match")).toBeNull()
        return reply({
          id: "openai",
          models: {
            wanted: { id: "wanted", cost: rate(8) },
          },
        })
      }) as unknown as typeof fetch,
    })
    const known = catalog.get(["known"])
    await startedPromise
    const wanted = catalog.get(["wanted"])
    release(reply(undefined, 304))
    expect(await known).toMatchObject({ models: { known: rate(1) } })
    expect(await wanted).toMatchObject({
      available: true,
      models: { wanted: rate(8) },
    })
    expect(calls).toBe(2)
  })

  test("a 404 from models.dev keeps cached rates; only an uncached provider is missing", async () => {
    const cacheDir = join(dir, "delisted")
    let time = T0
    let listed = true
    const catalog = createRateCatalog({
      cacheDir,
      now: () => time,
      fetch: (async () =>
        listed
          ? reply({ id: "openai", models: { present: { id: "present", cost: rate(5) } } })
          : reply(undefined, 404)) as unknown as typeof fetch,
    })
    await catalog.get(["present"])
    listed = false
    time = T0 + 30 * 24 * 60 * 60 * 1000
    const cached = await catalog.get(["present"])
    expect(cached).toMatchObject({ available: true, models: { present: rate(5) } })
    expect(cached.missing).toBeUndefined()

    const uncached = createRateCatalog({
      cacheDir: join(dir, "delisted-empty"),
      now: () => T0,
      fetch: (async () => reply(undefined, 404)) as unknown as typeof fetch,
    })
    expect(await uncached.get(["present"])).toMatchObject({ available: false, missing: true })
  })

  test("persists warm positive and negative additions for reopen", async () => {
    const cacheDir = join(dir, "warm-reopen")
    let calls = 0
    const catalog = createRateCatalog({
      cacheDir,
      now: () => T0,
      fetch: (async () => {
        calls++
        return reply({
          id: "openai",
          models: { present: { id: "present", cost: rate(5) } },
        })
      }) as unknown as typeof fetch,
    })
    await catalog.get(["present"])
    expect(await catalog.get(["present", "missing"])).toMatchObject({
      available: true,
      models: { present: rate(5), missing: null },
    })
    expect(calls).toBe(1)
    const saved = JSON.parse(readFileSync(join(cacheDir, "openai-v3.json"), "utf8"))
    expect(saved.models).toMatchObject({ present: rate(5), missing: null })

    const reopened = createRateCatalog({
      cacheDir,
      now: () => T0 + 1,
      fetch: (async () => {
        calls++
        throw new Error("persisted selection should be fresh")
      }) as unknown as typeof fetch,
    })
    expect(await reopened.get(["missing"])).toMatchObject({
      available: true,
      models: { missing: null },
    })
    expect(calls).toBe(1)
  })

  test("a refreshed complete provider snapshot removes rates from the old index", async () => {
    let time = T0
    let calls = 0
    const catalog = createRateCatalog({
      cacheDir: join(dir, "replacement"),
      now: () => time,
      fetch: (async () => {
        calls++
        return reply({
          id: "openai",
          models:
            calls === 1
              ? { removed: { id: "removed", cost: rate(9) } }
              : { current: { id: "current", cost: rate(10) } },
        })
      }) as unknown as typeof fetch,
    })
    expect(await catalog.get(["removed"])).toMatchObject({
      models: { removed: rate(9) },
    })
    time += 24 * 60 * 60 * 1000
    expect(await catalog.get(["current"])).toMatchObject({
      models: { current: rate(10) },
    })
    expect(await catalog.get(["removed"])).toMatchObject({
      available: true,
      models: { removed: null },
    })
    expect(calls).toBe(2)
  })

  test("returns only covered stale entries after offline refresh and backs off", async () => {
    const cacheDir = join(dir, "partial-offline")
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(
      join(cacheDir, "openai-v3.json"),
      JSON.stringify({
        version: 3,
        providerId: "openai",
        models: { covered: rate(6) },
        fetchedAt: T0,
        checkedAt: T0,
      }),
    )
    let time = T0 + 24 * 60 * 60 * 1000
    let calls = 0
    const catalog = createRateCatalog({
      cacheDir,
      now: () => time,
      fetch: (async () => {
        calls++
        throw new Error("offline")
      }) as unknown as typeof fetch,
    })
    expect(await catalog.get(["covered", "uncovered"])).toMatchObject({
      available: true,
      stale: true,
      fetchedAt: T0,
      models: { covered: rate(6) },
    })
    expect(Object.hasOwn((await catalog.get(["uncovered"])).models, "uncovered")).toBe(false)
    expect(calls).toBe(1)

    // A rollback clears the old wall-clock retry window instead of extending it.
    time = T0 - 1
    await catalog.get(["covered"])
    expect(calls).toBe(2)
    const reopened = createRateCatalog({
      cacheDir,
      now: () => time,
      fetch: (async () => {
        calls++
        throw new Error("backoff should survive cache reopen")
      }) as unknown as typeof fetch,
    })
    await reopened.get(["covered"])
    expect(calls).toBe(2)
    time = T0 + 24 * 60 * 60 * 1000
    await reopened.get(["covered"])
    expect(calls).toBe(3)
  })

  test("keeps complete warm positives after thousands of requested misses", async () => {
    let calls = 0
    const catalog = createRateCatalog({
      cacheDir: join(dir, "warm-many-misses"),
      now: () => T0,
      fetch: async () => {
        calls++
        return reply({ id: "openai", models: { present: { id: "present", cost: rate(7) } } })
      },
    })
    await catalog.get(["present"])
    await catalog.get(Array.from({ length: 4200 }, (_, i) => `missing-${i}`))
    expect((await catalog.get(["present"])).models.present).toEqual(rate(7))
    expect(calls).toBe(1)
  })

  test("refresh reprojects retained IDs before an offline reopen", async () => {
    for (const keep of [true, false]) {
      const cacheDir = join(dir, `refresh-retained-${keep}`)
      let time = T0
      let calls = 0
      const catalog = createRateCatalog({
        cacheDir,
        now: () => time,
        fetch: async () => {
          calls++
          const models: Record<string, unknown> = {
            current: { id: "current", cost: rate(3) },
          }
          if (calls === 1 || keep) {
            models.previous = { id: "previous", cost: rate(calls) }
          }
          return reply({ id: "openai", models })
        },
      })
      await catalog.get(["previous"])
      time += 24 * 60 * 60 * 1000
      await catalog.get(["current"])
      const reopened = createRateCatalog({
        cacheDir,
        now: () => time,
        fetch: async () => {
          throw new Error("offline")
        },
      })
      expect(await reopened.get(["previous"])).toMatchObject({
        available: true,
        models: { previous: keep ? rate(2) : null },
      })
    }
  })

  test("concurrent warm projections persist positives and negatives together", async () => {
    const cacheDir = join(dir, "concurrent-disk")
    const catalog = createRateCatalog({
      cacheDir,
      now: () => T0,
      fetch: async () =>
        reply({
          id: "openai",
          models: { present: { id: "present", cost: rate(4) } },
        }),
    })
    await catalog.get(["initial"])
    await Promise.all([
      catalog.get(["present"]),
      catalog.get(["absent"]),
      catalog.get(["another-absent"]),
    ])
    const reopened = createRateCatalog({
      cacheDir,
      now: () => T0,
      fetch: async () => {
        throw new Error("offline")
      },
    })
    expect(await reopened.get(["present", "absent", "another-absent"])).toMatchObject({
      available: true,
      models: { present: rate(4), absent: null, "another-absent": null },
    })
  })

  test("evicts retained IDs by serialized bytes as well as count", async () => {
    const cacheDir = join(dir, "byte-retention")
    const catalog = createRateCatalog({
      cacheDir,
      now: () => T0,
      fetch: async () => reply({ id: "openai", models: {} }),
    })
    await catalog.get(["initial"])
    const ids = Array.from({ length: 256 }, (_, i) => `${i}-${"x".repeat(5000)}`)
    await catalog.get(ids)
    const bytes = readFileSync(join(cacheDir, "openai-v3.json"))
    expect(bytes.byteLength).toBeLessThanOrEqual(1024 * 1024)
    const saved = JSON.parse(bytes.toString())
    expect(Object.keys(saved.models).length).toBeLessThan(256)
    expect(Object.keys(saved.models).length).toBeGreaterThan(0)
  })

  test("invalid or future cache timestamps cannot make stale data fresh", async () => {
    for (const [index, metadata] of [
      { fetchedAt: T0 + 1, checkedAt: T0 },
      { fetchedAt: T0, checkedAt: T0 + 1 },
      { fetchedAt: "invalid", checkedAt: T0 },
      { fetchedAt: T0, checkedAt: -1 },
    ].entries()) {
      const cacheDir = join(dir, `invalid-time-${index}`)
      mkdirSync(cacheDir, { recursive: true })
      writeFileSync(
        join(cacheDir, "openai-v3.json"),
        JSON.stringify({
          version: 3,
          providerId: "openai",
          models: { known: rate(1) },
          ...metadata,
        }),
      )
      let calls = 0
      const catalog = createRateCatalog({
        cacheDir,
        now: () => T0,
        fetch: async () => {
          calls++
          throw new Error("offline")
        },
      })
      expect(await catalog.get(["known"])).toMatchObject({ available: true, stale: true })
      expect(calls).toBe(1)
    }
  })

  test("rollback after reopening clears disk backoff without losing the source date", async () => {
    const cacheDir = join(dir, "rollback-reopen")
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(
      join(cacheDir, "openai-v3.json"),
      JSON.stringify({
        version: 3,
        providerId: "openai",
        models: { known: rate(1) },
        etag: '"original"',
        fetchedAt: T0,
        checkedAt: T0,
        retryAfter: T0 + 60_000,
      }),
    )
    let time = T0 + 1
    const validators: Array<string | null> = []
    const catalog = createRateCatalog({
      cacheDir,
      now: () => time,
      fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
        validators.push(new Headers(init?.headers).get("if-none-match"))
        return reply(undefined, 304)
      },
    })
    await catalog.get(["uncovered"])
    expect(validators).toEqual([])
    time = T0 - 3_600_000
    expect(await catalog.get(["known"])).toMatchObject({
      fetchedAt: T0,
      stale: true,
      models: { known: rate(1) },
    })
    expect(validators).toEqual([null])
    time = T0 + 24 * 60 * 60 * 1000
    expect(await catalog.get(["known"])).toMatchObject({ fetchedAt: T0, stale: false })
    expect(validators).toEqual([null, '"original"'])
  })
})

describe("OpenAI provider rate multipliers", () => {
  test("keeps the models.dev multiplier list with the rates it applies to", async () => {
    const multipliers = [{ when: { service_tier: { equals: "priority" } }, factor: { text: 2 } }]
    const cost = { text: { input: { price: 0.1 } }, multipliers }
    const catalog = createRateCatalog({
      cacheDir: join(dir, "multiplier-cache"),
      now: () => T0,
      fetch: (async () =>
        reply({
          id: "openai",
          models: { "gpt-6-luna": { id: "gpt-6-luna", cost } },
        })) as unknown as typeof fetch,
    })
    expect(await catalog.get(["gpt-6-luna"])).toMatchObject({
      models: { "gpt-6-luna": { text: { input: { price: 0.1 } }, multipliers } },
    })
  })
})

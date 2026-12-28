import { homedir } from "node:os"
import { join } from "node:path"
import { mkdir, open, rename, unlink, writeFile } from "node:fs/promises"
import { readBodyCapped } from "../shared/bytes.ts"
import { isRecord } from "../shared/record.ts"
import { PROVIDER_ID } from "../shared/provider-id.ts"

const FRESH_FOR_MS = 24 * 60 * 60 * 1000
const RETRY_AFTER_MS = 60 * 1000
const TIMEOUT_MS = 8 * 1000
const MAX_BYTES = 1024 * 1024
const MAX_RETAINED_IDS = 256
const CACHE_VERSION = 3
/** The provider a catalog reads when none is named: OpenAI, which OpenCode's own estimate uses. */
const DEFAULT_PROVIDER = "openai"

/** The models.dev shard of one provider; each provider is one file there. */
const sourceOf = (provider: string) =>
  `https://models.dev/experimental/v2.0/providers/${provider}.json`
const cacheFileOf = (provider: string) => `${provider}-v3.json`

type JsonValue = null | boolean | number | string | Array<JsonValue> | { [key: string]: JsonValue }
type Pricing = { [key: string]: JsonValue }
type CacheData = {
  models: Record<string, Pricing | null>
  etag?: string
  fetchedAt?: number
  checkedAt: number
  retryAfter?: number
}
type RateSnapshot = {
  selection: Array<string>
  models: Record<string, Pricing | null>
  fetchedAt?: number
  checkedAt?: number
  stale: boolean
  available: boolean
  /** Set when models.dev has no shard for this provider: the provider ID names no provider. */
  missing?: boolean
}
type Dependencies = {
  /** The models.dev provider whose rates this catalog reads. Defaults to OpenAI. */
  provider?: string
  cacheDir?: string
  fetch?: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>
  now?: () => number
}
type Generation = CacheData & {
  complete: boolean
  diskModels: Record<string, Pricing | null>
}
type Acquisition =
  | { status: "updated"; models: Record<string, Pricing | null> }
  | { status: "missing" }
  | { status: "unchanged" | "failed" }

function isJson(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return true
  }
  if (Array.isArray(value)) {
    return value.every(isJson)
  }
  return isRecord(value) && Object.values(value).every(isJson)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false
  }
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function validEtag(value: unknown): string | undefined {
  return typeof value === "string" && /^(?:W\/)?"[\u0021\u0023-\u007e]*"$/.test(value)
    ? value
    : undefined
}

function pricingOf(value: unknown): Pricing | null | undefined {
  if (value === undefined || value === null) {
    return null
  }
  if (!isPlainRecord(value) || !isPlainRecord(value.text) || !isJson(value)) {
    return null
  }
  const text: Record<string, JsonValue> = {}
  for (const side of ["input", "output"] as const) {
    const raw = value.text[side]
    if (raw === undefined) {
      continue
    }
    if (!isPlainRecord(raw)) {
      return null
    }
    const selected: Record<string, JsonValue> = {}
    for (const field of ["price", "cache", "overrides", "unit"] as const) {
      if (raw[field] !== undefined) {
        selected[field] = raw[field]
      }
    }
    text[side] = selected
  }
  const pricing: Pricing = { text }
  if (value.multipliers !== undefined && isJson(value.multipliers)) {
    pricing.multipliers = value.multipliers
  }
  return pricing
}

/** An empty map with no prototype, so an id such as "constructor" is an ordinary key. */
function emptyModels(): Record<string, Pricing | null> {
  const models: Record<string, Pricing | null> = {}
  Object.setPrototypeOf(models, null)
  return models
}

function validData(value: unknown, now: number, provider: string): CacheData | undefined {
  if (
    !isRecord(value) ||
    value.version !== CACHE_VERSION ||
    value.providerId !== provider ||
    !isPlainRecord(value.models)
  ) {
    return undefined
  }
  const entries = Object.entries(value.models)
  if (
    entries.length > MAX_RETAINED_IDS ||
    entries.some(([id, model]) => !id || (model !== null && !isPlainRecord(model)))
  ) {
    return undefined
  }
  const models = emptyModels()
  for (const [id, model] of entries) {
    if (model !== null && !isJson(model)) {
      return undefined
    }
    models[id] = pricingOf(model) ?? null
  }
  const fetchedAt =
    typeof value.fetchedAt === "number" && Number.isFinite(value.fetchedAt) && value.fetchedAt > 0
      ? value.fetchedAt
      : undefined
  const checkedAt =
    typeof value.checkedAt === "number" &&
    Number.isFinite(value.checkedAt) &&
    value.checkedAt > 0 &&
    fetchedAt !== undefined &&
    fetchedAt <= value.checkedAt
      ? value.checkedAt
      : 0
  const retryAfter =
    typeof value.retryAfter === "number" &&
    Number.isFinite(value.retryAfter) &&
    value.retryAfter > now
      ? Math.min(value.retryAfter, now + RETRY_AFTER_MS)
      : undefined
  return {
    models,
    etag: validEtag(value.etag),
    fetchedAt,
    checkedAt,
    retryAfter,
  }
}

function sortedBounded(
  models: Record<string, Pricing | null>,
  requested: Array<string>,
  limit = MAX_RETAINED_IDS,
) {
  const retained = emptyModels()
  const priority = [...new Set(requested)].filter((id) => Object.hasOwn(models, id))
  const remaining = Object.keys(models)
    .filter((id) => !priority.includes(id))
    .sort()
  for (const id of [...priority, ...remaining].slice(0, limit)) {
    retained[id] = models[id]
  }
  return retained
}

function covered(data: CacheData, selection: Array<string>) {
  return selection.every((id) => Object.hasOwn(data.models, id))
}

function fresh(data: CacheData, time: number) {
  return (
    Number.isFinite(time) &&
    data.fetchedAt !== undefined &&
    data.fetchedAt > 0 &&
    data.fetchedAt <= data.checkedAt &&
    data.checkedAt > 0 &&
    data.checkedAt <= time &&
    time - data.checkedAt < FRESH_FOR_MS
  )
}

/** The answer for a catalog that cannot read its provider: nothing is priced and nothing is fetched. */
function unavailable(selection: Array<string>): RateSnapshot {
  return { selection: [...selection].sort(), models: emptyModels(), stale: false, available: false }
}

export function createRateCatalog(deps: Dependencies = {}) {
  const provider = deps.provider ?? DEFAULT_PROVIDER
  if (!PROVIDER_ID.test(provider)) {
    return { get: async (selection: Array<string>) => unavailable(selection) }
  }
  const source = sourceOf(provider)
  const cacheDir =
    deps.cacheDir ??
    join(
      process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
      "opencode-usage-explorer",
      "models-dev",
    )
  const cachePath = join(cacheDir, cacheFileOf(provider))
  const fetcher = deps.fetch ?? fetch
  const now = deps.now ?? Date.now
  let generation: Generation | undefined
  let loadPromise: Promise<CacheData | undefined> | undefined
  let providerFlight: Promise<Acquisition> | undefined
  let retryUntil = 0
  let retryStarted = 0
  let writeQueue: Promise<void> = Promise.resolve()

  async function loadDisk(): Promise<CacheData | undefined> {
    try {
      const file = await open(cachePath, "r")
      let bytes: Buffer
      try {
        const buffer = Buffer.alloc(MAX_BYTES + 1)
        const read = await file.read(buffer, 0, buffer.length, 0)
        if (read.bytesRead > MAX_BYTES) {
          return undefined
        }
        bytes = buffer.subarray(0, read.bytesRead)
      } finally {
        await file.close()
      }
      const time = now()
      const data = validData(JSON.parse(bytes.toString("utf8")), time, provider)
      if (data?.retryAfter !== undefined) {
        retryStarted = time
      }
      return data
    } catch {
      return undefined
    }
  }

  async function persist(): Promise<void> {
    writeQueue = writeQueue.then(writeLatest)
    await writeQueue
  }

  async function writeLatest(): Promise<void> {
    const data = generation
    if (!data) {
      return
    }
    const path = cachePath
    const temp = `${path}.${process.pid}.${crypto.randomUUID()}.tmp`
    try {
      const models = { ...data.diskModels }
      const serialize = () =>
        JSON.stringify({
          version: CACHE_VERSION,
          providerId: provider,
          models,
          etag: data.etag,
          fetchedAt: data.fetchedAt,
          checkedAt: data.checkedAt,
          retryAfter: data.retryAfter,
        })
      let value = serialize()
      while (Buffer.byteLength(value, "utf8") > MAX_BYTES && Object.keys(models).length) {
        const last = Object.keys(models).at(-1)
        if (last === undefined) {
          break
        }
        delete models[last]
        value = serialize()
      }
      if (Buffer.byteLength(value, "utf8") > MAX_BYTES) {
        return
      }
      data.diskModels = models
      await mkdir(cacheDir, { recursive: true })
      await writeFile(temp, value, { mode: 0o600 })
      await rename(temp, path)
    } catch {
      try {
        await unlink(temp)
      } catch {
        // The temporary file may not exist.
      }
    }
  }

  async function getGeneration(): Promise<Generation | undefined> {
    if (generation) {
      return generation
    }
    loadPromise ??= loadDisk()
    const data = await loadPromise
    loadPromise = undefined
    if (!data) {
      return undefined
    }
    generation = { ...data, complete: false, diskModels: data.models }
    return generation
  }

  async function fetchProvider(
    conditional: boolean,
    requested: Array<string>,
  ): Promise<Acquisition> {
    if (providerFlight) {
      return providerFlight
    }
    const run = async (): Promise<Acquisition> => {
      const before = await getGeneration()
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
      try {
        const headers = new Headers({ accept: "application/json" })
        if (conditional && before?.etag) {
          headers.set("if-none-match", before.etag)
        }
        const response = await fetcher(source, {
          method: "GET",
          headers,
          credentials: "omit",
          redirect: "manual",
          signal: controller.signal,
        })
        const checkedAt = now()
        if (
          response.status === 304 &&
          conditional &&
          before?.fetchedAt !== undefined &&
          before.fetchedAt <= checkedAt
        ) {
          generation = { ...before, checkedAt, retryAfter: undefined }
          await persist()
          retryUntil = 0
          retryStarted = 0
          return { status: "unchanged" }
        }
        if (response.status === 404) {
          return { status: "missing" }
        }
        if (!response.ok || response.status !== 200 || response.redirected) {
          throw new Error("Unusable provider response")
        }
        if (response.url && new URL(response.url).origin !== "https://models.dev") {
          throw new Error("Unexpected provider response origin")
        }
        const body = await boundedJson(response)
        if (!isRecord(body) || body.id !== provider || !isRecord(body.models)) {
          throw new Error("Provider shard identity mismatch")
        }
        const projected = emptyModels()
        for (const [id, model] of Object.entries(body.models)) {
          if (!isRecord(model) || model.id !== id) {
            throw new Error("Malformed provider shard")
          }
          const pricing = pricingOf(model.cost)
          if (pricing === undefined) {
            throw new Error("Malformed provider pricing")
          }
          projected[id] = pricing
        }
        const diskEntries: Record<string, Pricing | null> = emptyModels()
        for (const id of new Set([...Object.keys(before?.diskModels ?? {}), ...requested])) {
          diskEntries[id] = Object.hasOwn(projected, id) ? projected[id] : null
        }
        const diskModels = sortedBounded(diskEntries, requested)
        const fetchedAt = now()
        generation = {
          models: projected,
          diskModels,
          etag: validEtag(response.headers.get("etag")),
          fetchedAt,
          checkedAt: fetchedAt,
          complete: true,
        }
        retryUntil = 0
        retryStarted = 0
        await persist()
        return { status: "updated", models: projected }
      } catch {
        retryStarted = now()
        retryUntil = retryStarted + RETRY_AFTER_MS
        if (generation) {
          generation = { ...generation, retryAfter: retryUntil }
          await persist()
        }
        return { status: "failed" }
      } finally {
        clearTimeout(timeout)
      }
    }
    providerFlight = run()
    try {
      return await providerFlight
    } finally {
      providerFlight = undefined
    }
  }

  async function resolve(selection: Array<string>): Promise<Acquisition | undefined> {
    let data = await getGeneration()
    const time = now()
    if (data && (data.complete || covered(data, selection)) && fresh(data, time)) {
      return undefined
    }
    if (retryStarted && time < retryStarted) {
      retryStarted = 0
      retryUntil = 0
      if (data) {
        data.retryAfter = undefined
      }
    }
    if (time < Math.max(retryUntil, data?.retryAfter ?? 0)) {
      return undefined
    }
    const canValidate = Boolean(
      data?.etag &&
      data.fetchedAt !== undefined &&
      data.fetchedAt <= time &&
      (data.complete || covered(data, selection)),
    )
    let outcome = await fetchProvider(canValidate, selection)
    data = generation
    if (outcome.status === "unchanged" && data && !(data.complete || covered(data, selection))) {
      outcome = await fetchProvider(false, selection)
    }
    return outcome.status === "unchanged" || outcome.status === "failed" ? undefined : outcome
  }

  async function addSelection(selection: Array<string>, projected: Record<string, Pricing | null>) {
    if (!generation?.complete) {
      return
    }
    const diskModels = { ...generation.diskModels }
    for (const id of selection) {
      diskModels[id] = Object.hasOwn(projected, id) ? projected[id] : null
    }
    generation = {
      ...generation,
      diskModels: sortedBounded(diskModels, selection),
    }
    await persist()
  }

  return {
    async get(selection: Array<string>): Promise<RateSnapshot> {
      if (selection.some((id) => !id) || new Set(selection).size !== selection.length) {
        throw new Error("Model selection must contain unique non-empty IDs")
      }
      const sorted = [...selection].sort()
      if (sorted.length === 0) {
        return { selection: sorted, models: {}, stale: false, available: false }
      }
      const acquisition = await resolve(sorted)
      const data = generation
      if (acquisition?.status === "updated" && generation?.models === acquisition.models) {
        await addSelection(sorted, acquisition.models)
      } else if (
        acquisition?.status !== "missing" &&
        data?.complete &&
        sorted.some((id) => !Object.hasOwn(data.diskModels, id))
      ) {
        await addSelection(sorted, data.models)
      }
      const models = emptyModels()
      let coveredCount = 0
      for (const id of sorted) {
        if (acquisition?.status === "updated") {
          models[id] = Object.hasOwn(acquisition.models, id) ? acquisition.models[id] : null
          coveredCount++
        } else if (data?.complete || (data && Object.hasOwn(data.models, id))) {
          models[id] = data.complete ? (data.models[id] ?? null) : data.models[id]
          coveredCount++
        }
      }
      if (!data || coveredCount === 0) {
        // A 404 with no cached rates means models.dev has no catalog for the provider. Cached rates
        // for a 404 are used above, so only an uncached provider is reported as missing.
        return {
          selection: sorted,
          models,
          stale: false,
          available: false,
          ...(acquisition?.status === "missing" ? { missing: true } : {}),
        }
      }
      const checkedAt = data.checkedAt
      const time = now()
      const stale = !fresh(data, time)
      return {
        selection: sorted,
        models,
        fetchedAt: data.fetchedAt,
        checkedAt,
        stale,
        available: coveredCount > 0,
      }
    },
  }
}

async function boundedJson(response: Response): Promise<unknown> {
  const contentLength = Number(response.headers.get("content-length"))
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
    throw new Error("Provider response exceeds the snapshot limit")
  }
  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error("Provider response has no body")
  }
  const bytes = await readBodyCapped(
    reader,
    MAX_BYTES,
    () => new Error("Provider response exceeds the snapshot limit"),
  )
  return JSON.parse(new TextDecoder().decode(bytes))
}

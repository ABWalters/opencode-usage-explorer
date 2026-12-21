import { resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { resolveConfig } from "../server/options.ts"
import { createUsage } from "../server/usage.ts"
import { TokenUsageRPC } from "../wire/contract.ts"
import type { UsageRpc } from "../wire/contract.ts"
import { CALLS_PAGE_MAX, CallsRequest } from "../wire/tools.ts"
import { ApiPricingRequest } from "../wire/api-pricing.ts"
import { InfoRequest } from "../wire/info.ts"
import { SessionDayRequest, SessionRequest } from "../wire/session.ts"
import { SessionsRequest } from "../wire/sessions.ts"
import { ToolCallsRequest } from "../wire/tools.ts"
import { TotalsRequest } from "../wire/totals.ts"
import { windowProblem } from "../shared/time.ts"
import { StandaloneTotalsRequest, StandaloneTotalsResponse } from "./contract.ts"
import { CapacityRequest } from "../wire/capacity.ts"

const BODY_MAX = 32 * 1024
const RESPONSE_MAX = 4 * 1024 * 1024
const ASSET_DIR = fileURLToPath(new URL("../../dist/standalone/", import.meta.url))
type Method = keyof UsageRpc

const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
}

class HttpFailure extends Error {
  readonly status: number
  readonly httpFailure = true

  constructor(message: string, status: number) {
    super(message)
    this.name = "HttpFailure"
    this.status = status
  }
}

function isHttpFailure(error: unknown): error is HttpFailure {
  return (
    error !== null &&
    typeof error === "object" &&
    "httpFailure" in error &&
    error.httpFailure === true &&
    "status" in error &&
    typeof error.status === "number" &&
    "message" in error &&
    typeof error.message === "string"
  )
}

function isDbFailure(error: unknown): error is { name: "DbError"; code: string; message: string } {
  return (
    error !== null &&
    typeof error === "object" &&
    "name" in error &&
    error.name === "DbError" &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  )
}

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: jsonHeaders })
}

function safeFailure(error: unknown) {
  if (!isDbFailure(error)) {
    return { code: "query", message: "Could not read OpenCode usage." }
  }
  if (error.code === "database-missing") {
    return {
      code: error.code,
      message: "No OpenCode database is available at the configured path. Check --database.",
    }
  }
  if (error.code === "query" || error.code === "worker-crashed") {
    return { code: error.code, message: "Could not read OpenCode usage." }
  }
  return { code: error.code, message: error.message }
}

async function readJson(request: Request) {
  const declared = request.headers.get("content-length")
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > BODY_MAX)) {
    throw new HttpFailure("Request body is too large.", 413)
  }
  if (!request.body) {
    throw new HttpFailure("A JSON request body is required.", 400)
  }
  const reader = request.body.getReader()
  const chunks: Array<Uint8Array> = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      size += value.byteLength
      if (size > BODY_MAX) {
        await reader.cancel()
        throw new HttpFailure("Request body is too large.", 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch {
    throw new HttpFailure("Invalid JSON request body.", 400)
  }
}

function parseInput<T>(schema: { parse: (input: unknown) => T }, input: unknown): T {
  try {
    return schema.parse(input)
  } catch {
    throw new HttpFailure("Invalid usage request.", 400)
  }
}

async function checkedOutput(method: Method, output: unknown): Promise<string> {
  const schema = TokenUsageRPC.methods[method].output
  const result = await schema["~standard"].validate(output)
  if ("issues" in result) {
    throw new Error("Usage response did not match its contract.")
  }
  const body = JSON.stringify(result.value)
  if (new TextEncoder().encode(body).byteLength > RESPONSE_MAX) {
    throw new HttpFailure("Usage response is too large.", 413)
  }
  return body
}

function sameOriginRequest(request: Request, host: string, origin: string) {
  if (request.headers.get("host") !== host) {
    return false
  }
  const sentOrigin = request.headers.get("origin")
  if (sentOrigin === null) {
    return true
  }
  try {
    return new URL(sentOrigin).origin === origin
  } catch {
    return false
  }
}

function routePath(pathname: string) {
  if (pathname === "/") {
    return "index.html"
  }
  if (!/^\/assets\/[a-zA-Z0-9._/-]+$/.test(pathname) || pathname.includes("..")) {
    return undefined
  }
  return pathname.slice(1)
}

function requestMethod(pathname: string): Method | undefined {
  if (!pathname.startsWith("/api/")) {
    return undefined
  }
  const name = pathname.slice("/api/".length)
  if (
    name === "totals" ||
    name === "sessions" ||
    name === "session" ||
    name === "sessionDay" ||
    name === "toolCalls" ||
    name === "toolCallList" ||
    name === "apiPricing"
  ) {
    return name
  }
  return undefined
}

function selectsDatabase(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(selectsDatabase)
  }
  if (value === null || typeof value !== "object") {
    return false
  }
  for (const [key, nested] of Object.entries(value)) {
    if (["database", "dbPath", "path"].includes(key) || selectsDatabase(nested)) {
      return true
    }
  }
  return false
}

export function createStandaloneHandler(options: {
  usage: ReturnType<typeof createUsage>
  port: number | (() => number)
  assetDir?: string
  fillApiPricing: boolean
}) {
  const assetDir = resolve(options.assetDir ?? ASSET_DIR)
  const handlers: Record<Method, (input: unknown) => Promise<unknown>> = {
    info: async (input) => {
      parseInput(InfoRequest, input)
      return options.usage.info()
    },
    totals: (input) => options.usage.totals(parseInput(TotalsRequest, input)),
    capacity: async (input) => {
      parseInput(CapacityRequest, input)
      return { providers: [] }
    },
    sessions: (input) => options.usage.sessions(parseInput(SessionsRequest, input)),
    session: (input) => options.usage.session(parseInput(SessionRequest, input)),
    sessionDay: (input) => {
      const request = parseInput(SessionDayRequest, input)
      const problem = windowProblem(request.from, request.to)
      if (problem) {
        throw new HttpFailure(problem, 400)
      }
      return options.usage.sessionDay(request)
    },
    apiPricing: (input) => options.usage.apiPricing(parseInput(ApiPricingRequest, input)),
    toolCalls: (input) => options.usage.toolCalls(parseInput(ToolCallsRequest, input)),
    toolCallList: (input) => {
      const request = parseInput(CallsRequest, input)
      if (
        !Number.isSafeInteger(request.offset) ||
        request.offset < 0 ||
        !Number.isInteger(request.limit) ||
        request.limit < 0 ||
        request.limit > CALLS_PAGE_MAX
      ) {
        throw new HttpFailure(
          `Paging requires a non-negative integer offset and an integer limit from 0 through ${CALLS_PAGE_MAX}.`,
          400,
        )
      }
      return options.usage.toolCallList(request)
    },
  }
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const port = typeof options.port === "function" ? options.port() : options.port
    const host = `127.0.0.1:${port}`
    const origin = `http://${host}`
    if (!sameOriginRequest(request, host, origin)) {
      return new Response("Local requests only.", { status: 403, headers: jsonHeaders })
    }
    if (url.pathname === "/api/config") {
      if (request.method !== "GET") {
        return new Response("Method not allowed.", { status: 405, headers: jsonHeaders })
      }
      return jsonResponse({ fillApiPricing: options.fillApiPricing })
    }
    if (url.pathname === "/api/standaloneTotals") {
      if (request.method !== "POST") {
        return new Response("Method not allowed.", { status: 405, headers: jsonHeaders })
      }
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
        return new Response("Content-Type must be application/json.", {
          status: 415,
          headers: jsonHeaders,
        })
      }
      try {
        const raw = await readJson(request)
        if (selectsDatabase(raw)) {
          throw new HttpFailure("Database selection is not accepted by the local API.", 400)
        }
        const input = parseInput(StandaloneTotalsRequest, raw)
        const output = StandaloneTotalsResponse.parse(await options.usage.standaloneTotals(input))
        const body = JSON.stringify(output)
        if (new TextEncoder().encode(body).byteLength > RESPONSE_MAX) {
          throw new HttpFailure("Usage response is too large.", 413)
        }
        return new Response(body, { headers: jsonHeaders })
      } catch (error) {
        if (isHttpFailure(error)) {
          return new Response(error.message, { status: error.status, headers: jsonHeaders })
        }
        const safe = safeFailure(error)
        return jsonResponse({ error: safe }, safe.code === "window-too-large" ? 400 : 500)
      }
    }
    const method = requestMethod(url.pathname)
    if (method) {
      if (request.method !== "POST") {
        return new Response("Method not allowed.", { status: 405, headers: jsonHeaders })
      }
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
        return new Response("Content-Type must be application/json.", {
          status: 415,
          headers: jsonHeaders,
        })
      }
      try {
        const raw = await readJson(request)
        if (selectsDatabase(raw)) {
          return new Response("Database selection is not accepted by the local API.", {
            status: 400,
            headers: jsonHeaders,
          })
        }
        const output = await handlers[method](raw)
        const body = await checkedOutput(method, output)
        return new Response(body, { headers: jsonHeaders })
      } catch (error) {
        if (isHttpFailure(error)) {
          return new Response(error.message, { status: error.status, headers: jsonHeaders })
        }
        const safe = safeFailure(error)
        return jsonResponse({ error: safe }, safe.code === "window-too-large" ? 400 : 500)
      }
    }
    if (url.pathname.startsWith("/api/")) {
      return new Response("Not found.", { status: 404, headers: jsonHeaders })
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed.", { status: 405, headers: jsonHeaders })
    }
    const relative = routePath(url.pathname)
    if (!relative) {
      return new Response("Not found.", { status: 404, headers: jsonHeaders })
    }
    const file = resolve(assetDir, relative)
    if (file !== assetDir && !file.startsWith(`${assetDir}${sep}`)) {
      return new Response("Not found.", { status: 404, headers: jsonHeaders })
    }
    const asset = Bun.file(file)
    if (!(await asset.exists())) {
      return new Response("Not found.", { status: 404, headers: jsonHeaders })
    }
    return new Response(request.method === "HEAD" ? null : asset, {
      headers: {
        "content-type": asset.type,
        "cache-control":
          relative === "index.html" ? "no-store" : "public, max-age=31536000, immutable",
        "content-security-policy":
          "default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    })
  }
}

export async function startStandaloneServer(options: {
  port?: number
  database?: string
  apiPricing?: boolean
  assetDir?: string
}) {
  const assetDir = resolve(options.assetDir ?? ASSET_DIR)
  if (!(await Bun.file(resolve(assetDir, "index.html")).exists())) {
    throw new Error(
      "Standalone assets are missing. Run `pnpm build` in the Usage Explorer checkout.",
    )
  }
  const port = options.port ?? 4178
  const config = resolveConfig({
    ...(options.database ? { database: options.database } : {}),
    fillApiPricing: options.apiPricing ?? false,
  })
  const usage = createUsage({ ...config, listModels: async () => [] })
  try {
    let boundPort = port
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port,
      fetch: createStandaloneHandler({
        usage,
        port: () => boundPort,
        assetDir,
        fillApiPricing: config.fillApiPricing,
      }),
    })
    boundPort = server.port ?? port
    const actualPort = server.port ?? port
    return {
      port: actualPort,
      url: `http://127.0.0.1:${actualPort}`,
      close: async () => {
        await Promise.resolve(server.stop())
        usage.close()
      },
    }
  } catch (error) {
    usage.close()
    throw error
  }
}

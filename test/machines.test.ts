import { describe, expect, test } from "bun:test"
import type { Machine } from "../src/fleet/types.ts"
import { pickServer } from "../src/gui/state/machines.ts"

const machine = (server: string, online = true): Machine => ({ server, name: server, online })
const listed = [machine("sidecar"), machine("ssh:host-b", false)]

describe("pickServer", () => {
  test("keeps the chosen server while the machines list it", () => {
    expect(pickServer("ssh:host-b", listed, "sidecar")).toBe("ssh:host-b")
  })

  test("falls back when the chosen server is no longer listed", () => {
    expect(pickServer("ssh:gone", listed, "sidecar")).toBe("sidecar")
  })

  test("keeps the chosen server before the machines are probed", () => {
    expect(pickServer("ssh:host-b", [], undefined)).toBe("ssh:host-b")
    expect(pickServer("ssh:host-b", [], "sidecar")).toBe("ssh:host-b")
  })

  test("uses the fallback when nothing is chosen", () => {
    expect(pickServer(undefined, [], "sidecar")).toBe("sidecar")
    expect(pickServer(undefined, listed, "sidecar")).toBe("sidecar")
  })

  test("is undefined when neither a choice nor a fallback exists", () => {
    expect(pickServer(undefined, [], undefined)).toBeUndefined()
    expect(pickServer(undefined, listed, undefined)).toBeUndefined()
  })
})

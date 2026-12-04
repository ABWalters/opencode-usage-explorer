import { describe, expect, test } from "bun:test"
import { callsHead, fmtCalls } from "../src/model/tools/format.ts"

describe("call counts", () => {
  test("the noun agrees with the count", () => {
    expect(fmtCalls(1)).toBe("1 call")
    expect(fmtCalls(0)).toBe("0 calls")
    expect(fmtCalls(2)).toBe("2 calls")
    expect(fmtCalls(1200)).toBe("1,200 calls")
  })

  test("a failed or unknown total shows no count", () => {
    expect(callsHead(undefined, undefined)).toBeUndefined()
    expect(callsHead(0, "Couldn't load calls: timeout")).toBeUndefined()
    expect(callsHead(3, undefined)).toBe("3 calls")
  })
})

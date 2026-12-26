type ModelPricingStatus = "loading" | "unavailable" | "not-applicable" | undefined

/** Whether the current view has a pricing request to show, or is waiting for one. */
export function modelPricingStatus(input: {
  enabled: boolean
  periodCurrent: boolean
  hasUsage: boolean
  selectedDayHasRows: boolean
  requestAvailable: boolean
  requestStatus: "loading" | "unavailable" | undefined
  result: { unavailable?: boolean } | undefined
}): ModelPricingStatus {
  if (!input.enabled) {
    return undefined
  }
  if (!input.periodCurrent) {
    return "loading"
  }
  if (!input.hasUsage || !input.selectedDayHasRows || !input.requestAvailable) {
    return "not-applicable"
  }
  if (input.requestStatus) {
    return input.requestStatus
  }
  if (input.result?.unavailable) {
    return "unavailable"
  }
  return input.result ? undefined : "loading"
}

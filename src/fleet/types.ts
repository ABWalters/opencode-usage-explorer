/** One machine in the selector: a server that answered, or one that did not. */
export type Machine = {
  /** `ServerRef.id` of the server that answers for it; also the selector's value. */
  server: string
  /** The machine's hostname once it answered, else the server's display name. */
  name: string
  online: boolean
  /** Why an offline machine is offline. */
  reason?: string
}

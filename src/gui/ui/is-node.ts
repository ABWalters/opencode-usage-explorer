/** Whether a DOM event target is a node. Checks the shape rather than `instanceof`, which fails across frames. */
export const isNode = (target: EventTarget | null): target is Node =>
  target !== null && "nodeType" in target

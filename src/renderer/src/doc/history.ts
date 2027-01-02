// The states of one document, for undo and redo.
export type History<T> = {
  readonly current: T
  readonly canUndo: boolean
  readonly canRedo: boolean
  push(next: T): void
  // The state now current, or undefined if there was nowhere to go.
  undo(): T | undefined
  redo(): T | undefined
}

export const HISTORY_LIMITS = { steps: 30, bytes: 256 * 1024 * 1024 }

export function createHistory<T extends { bytes: Uint8Array }>(initial: T, limits = HISTORY_LIMITS): History<T> {
  const states = [initial]
  let at = 0
  const size = (): number => states.reduce((sum, state) => sum + state.bytes.byteLength, 0)
  const move = (to: number): T | undefined => {
    if (to < 0 || to >= states.length) return undefined
    at = to
    return states[at]
  }
  return {
    get current() {
      return states[at]
    },
    get canUndo() {
      return at > 0
    },
    get canRedo() {
      return at < states.length - 1
    },
    push(next) {
      states.splice(at + 1, states.length, next)
      at = states.length - 1
      // The oldest go first; the current state never does.
      while (at > 0 && (at > limits.steps || size() > limits.bytes)) {
        states.shift()
        at--
      }
    },
    undo: () => move(at - 1),
    redo: () => move(at + 1)
  }
}

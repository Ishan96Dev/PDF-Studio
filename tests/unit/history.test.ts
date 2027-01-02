import { describe, expect, it } from 'vitest'
import { createHistory, HISTORY_LIMITS } from '../../src/renderer/src/doc/history'

const state = (id: number, size = 1) => ({ id, bytes: new Uint8Array(size) })

describe('history', () => {
  it('undoes and redoes in order, and a new change drops what was undone', () => {
    const history = createHistory(state(0))
    history.push(state(1))
    history.push(state(2))
    expect([history.undo()?.id, history.undo()?.id, history.undo()]).toEqual([1, 0, undefined])
    expect(history.redo()?.id).toBe(1)
    history.push(state(3))
    expect([history.canRedo, history.redo(), history.undo()?.id]).toEqual([false, undefined, 1])
  })

  it('drops the oldest at the limits, and never the current state', () => {
    expect(HISTORY_LIMITS).toEqual({ steps: 30, bytes: 256 * 1024 * 1024 })
    const history = createHistory(state(0), { steps: 2, bytes: 100 })
    for (const id of [1, 2, 3]) history.push(state(id))
    expect([history.undo()?.id, history.undo()?.id, history.undo()]).toEqual([2, 1, undefined])

    const small = createHistory(state(0, 40), { steps: 30, bytes: 100 })
    small.push(state(1, 40))
    small.push(state(2, 40))
    expect([small.undo()?.id, small.undo()]).toEqual([1, undefined])
    small.push(state(3, 500))
    expect([small.current.id, small.canUndo]).toEqual([3, false])
  })
})

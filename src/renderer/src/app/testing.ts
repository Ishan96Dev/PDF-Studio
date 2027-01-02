// What the end to end tests reach into. Loaded only when run from source with the
// testing flag; see main/index.ts.
import { createElement } from 'react'
import { applyEdit } from '../doc/edit'
import { useSessions } from '../doc/session'
import { registerAsk, registerJob, registerTask, registry } from '../features/registry'
import { showTask } from '../features/show'
import { createOcr } from '../ocr'

Object.assign(window, {
  studioTest: { applyEdit, sessions: useSessions, clearTasks: () => registry.tasks.clear(), registerAsk, registerJob, registerTask, showTask, createElement, createOcr }
})

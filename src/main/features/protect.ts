import type { ProtectApi } from '../../shared/features/protect'
import type { Handlers } from './types'

// Every argument is untrusted: check it. The sender is checked before this runs.
export const protect: Handlers<ProtectApi> = {}

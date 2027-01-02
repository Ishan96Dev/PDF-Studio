import type { OrganizeApi } from '../../shared/features/organize'
import type { Handlers } from './types'

// Every argument is untrusted: check it. The sender is checked before this runs.
export const organize: Handlers<OrganizeApi> = {}

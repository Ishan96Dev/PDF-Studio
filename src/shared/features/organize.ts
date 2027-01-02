// What the page may ask of the main process for the organize area. Each method takes
// one argument and resolves. Add it to the interface and to the list below, and
// write it in src/main/features/organize.ts.
export interface OrganizeApi {}

export const organizeMethods: Record<keyof OrganizeApi, true> = {}

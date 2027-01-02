// What the page may ask of the main process for the protect area. Each method takes
// one argument and resolves. Add it to the interface and to the list below, and
// write it in src/main/features/protect.ts.
export interface ProtectApi {}

export const protectMethods: Record<keyof ProtectApi, true> = {}

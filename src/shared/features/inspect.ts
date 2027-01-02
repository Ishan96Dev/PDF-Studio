// What the page may ask of the main process for the inspect area. Each method takes
// one argument and resolves. Add it to the interface and to the list below, and
// write it in src/main/features/inspect.ts.
export interface InspectApi {}

export const inspectMethods: Record<keyof InspectApi, true> = {}

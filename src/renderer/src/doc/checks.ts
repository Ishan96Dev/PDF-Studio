// What must be settled with the user before a document goes out of the app:
// saved, printed, exported or closed. A check with nothing to ask gives null.
export type Check = (sessionId: string) => (() => Promise<boolean>) | null

export const outputChecks: Check[] = []

export const pending = (sessionId: string): boolean => outputChecks.some((check) => check(sessionId) !== null)

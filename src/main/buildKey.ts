// The AI key this build carries, empty if it was built without one. Never log
// it, send it to the page or write it down.
export const builtInNvidiaKey = (): string =>
  typeof __NVIDIA_API_KEY__ === 'string' ? __NVIDIA_API_KEY__ : ''

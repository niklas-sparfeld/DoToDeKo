// Accessing the property itself can throw when site storage is blocked.
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

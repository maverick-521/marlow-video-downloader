export function allowHit(store, key, now, { limit = 8, windowMs = 10 * 60 * 1000 } = {}) {
  const recent = (store.get(key) ?? []).filter((stamp) => now - stamp < windowMs)
  if (recent.length >= limit) {
    store.set(key, recent)
    return false
  }
  recent.push(now)
  store.set(key, recent)
  return true
}

type RelayEvent = 'driver:location' | 'delivery:status'

type RelayCallback = (data: Record<string, unknown>) => void

class MockWsRelay {
  private listeners = new Map<string, Set<RelayCallback>>()

  on(event: RelayEvent, cb: RelayCallback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set())
    }
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  emit(event: RelayEvent, data: Record<string, unknown>) {
    this.listeners.get(event)?.forEach((cb) => cb(data))
  }

  removeAll() {
    this.listeners.clear()
  }
}

export const mockWsRelay = new MockWsRelay()

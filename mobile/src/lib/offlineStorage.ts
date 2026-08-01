import { File, Directory, Paths } from 'expo-file-system'

const MAX_EVENTS = 1000

export type OfflineEventType = 'GPS_COORDINATE' | 'STATUS_CHANGE' | 'RECEIPT_UPLOAD' | 'CHAT_MESSAGE'

export interface OfflineEvent {
  id: string
  type: OfflineEventType
  payload: Record<string, unknown>
  createdAt: string
  synced: boolean
}

let cachedQueue: OfflineEvent[] | null = null

function ensureQueueDir() {
  const dir = new Directory(Paths.document, 'offline')
  if (!dir.exists) dir.create()
}

function getQueueFile(): File {
  ensureQueueDir()
  return new File(new Directory(Paths.document, 'offline'), 'queue.json')
}

async function readQueue(): Promise<OfflineEvent[]> {
  if (cachedQueue) return cachedQueue

  const file = getQueueFile()

  try {
    const content = await file.text()
    cachedQueue = JSON.parse(content)
    return cachedQueue!
  } catch {
    cachedQueue = []
    return []
  }
}

async function writeQueue(queue: OfflineEvent[]): Promise<void> {
  cachedQueue = queue
  const file = getQueueFile()
  await file.write(JSON.stringify(queue))
}

export async function addEvent(event: Omit<OfflineEvent, 'synced'>): Promise<void> {
  const queue = await readQueue()
  queue.push({ ...event, synced: false })

  if (queue.length > MAX_EVENTS) {
    queue.splice(0, queue.length - MAX_EVENTS)
  }

  await writeQueue(queue)
}

export async function getPendingEvents(): Promise<OfflineEvent[]> {
  const queue = await readQueue()
  return queue.filter((e) => !e.synced)
}

export async function markAsSynced(eventIds: string[]): Promise<void> {
  const queue = await readQueue()
  for (const event of queue) {
    if (eventIds.includes(event.id)) {
      event.synced = true
    }
  }
  await writeQueue(queue)
}

export async function clearSynced(): Promise<void> {
  const queue = await readQueue()
  const unsynced = queue.filter((e) => !e.synced)
  await writeQueue(unsynced)
}

export async function getQueueSize(): Promise<{ total: number; pending: number }> {
  const queue = await readQueue()
  return {
    total: queue.length,
    pending: queue.filter((e) => !e.synced).length,
  }
}

import { query } from '../db'

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

interface ExpoPushMessage {
  to: string
  title: string
  body: string
  data?: Record<string, unknown>
  sound?: string | null
  badge?: number
  channelId?: string
}

/**
 * Send push notifications via Expo Push Service (HTTP API).
 * Handles batching (max 100 per request) and error responses.
 */
export async function sendPushNotifications(messages: ExpoPushMessage[]): Promise<void> {
  if (messages.length === 0) return

  // Expo allows max 100 messages per request
  const BATCH_SIZE = 100
  for (let i = 0; i < messages.length; i += BATCH_SIZE) {
    const batch = messages.slice(i, i + BATCH_SIZE)
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(batch),
      })

      if (!res.ok) {
        console.error('[Push] Expo API error:', res.status, await res.text())
      }
    } catch (err) {
      console.error('[Push] Failed to send batch:', err)
    }
  }
}

/**
 * Send push to a single user (all their registered tokens).
 */
export async function notifyUser(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  const tokens = await query<{ token: string }>(
    'SELECT token FROM push_tokens WHERE user_id = $1',
    [userId]
  )

  if (tokens.length === 0) return

  const messages: ExpoPushMessage[] = tokens.map((t) => ({
    to: t.token,
    title,
    body,
    data: data ?? {},
    sound: 'default',
    channelId: 'default',
  }))

  await sendPushNotifications(messages)
}

/**
 * Send push to multiple users at once.
 */
export async function notifyUsers(
  userIds: string[],
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  if (userIds.length === 0) return

  const tokens = await query<{ token: string }>(
    'SELECT token FROM push_tokens WHERE user_id = ANY($1)',
    [userIds]
  )

  if (tokens.length === 0) return

  const messages: ExpoPushMessage[] = tokens.map((t) => ({
    to: t.token,
    title,
    body,
    data: data ?? {},
    sound: 'default',
    channelId: 'default',
  }))

  await sendPushNotifications(messages)
}

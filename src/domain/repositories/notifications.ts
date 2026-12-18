// What the bell reads from notification-api. The shell defines this port; infrastructure/api/notifications.ts
// implements it. The shell owns the badge only: the inbox lives in mfe-me.

export interface UnreadCountSource {
  /** `GET /api/v1/notifications/unread-count`: how many notifications the signed-in user has not read. */
  unreadCount(signal?: AbortSignal): Promise<number>
}

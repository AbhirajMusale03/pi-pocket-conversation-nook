let pending: Promise<typeof import("@/components/pi/ChatScreen")> | undefined;

/** Shared, cached import so the chat chunk is ready before the greeting card is tapped. */
export function preloadChatScreen() {
  pending ??= import("@/components/pi/ChatScreen");
  return pending;
}

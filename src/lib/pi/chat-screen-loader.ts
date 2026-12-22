import type { ComponentType } from "react";

type ChatScreenComponent = ComponentType<{ threadId: string }>;

let loaded: ChatScreenComponent | undefined;
let pending: Promise<ChatScreenComponent> | undefined;

/** Shared, cached import so the chat chunk is ready before the greeting card is tapped. */
export function preloadChatScreen(): Promise<ChatScreenComponent> {
  pending ??= import("@/components/pi/ChatScreen").then((module) => {
    loaded = module.default;
    return module.default;
  });
  return pending;
}

/** Returns the chat component once loaded, so a tap opens it with no lazy-load wait. */
export function getLoadedChatScreen(): ChatScreenComponent | undefined {
  return loaded;
}

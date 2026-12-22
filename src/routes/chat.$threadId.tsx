import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";

import { GreetingSanctuary } from "@/components/pi/GreetingSanctuary";
import { PiSplash } from "@/components/pi/PiSplash";
import { preloadChatScreen } from "@/lib/pi/chat-screen-loader";
import { getMemories, getThreads } from "@/lib/pi/storage";

// The chat reads this phone's saved history, so it renders only in the browser.
const ChatScreen = lazy(preloadChatScreen);

export const Route = createFileRoute("/chat/$threadId")({
  head: () => ({
    meta: [
      { title: "Chat with Pi — Pi, Your Personal Ai" },
      { name: "description", content: "A private, heart-to-heart conversation between Abhiraj and Pi." },
      { property: "og:title", content: "Chat with Pi" },
      { property: "og:description", content: "A private, heart-to-heart conversation between Abhiraj and Pi 🤍" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChatPage,
});

function ChatPage() {
  const { threadId } = Route.useParams();
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    void preloadChatScreen();
  }, []);
  if (!entered) {
    return (
      <ClientOnly fallback={<PiSplash />}>
        <GreetingSanctuary memories={getMemories()} threads={getThreads()} onEnter={() => setEntered(true)} />
      </ClientOnly>
    );
  }
  return (
    <ClientOnly fallback={<PiSplash />}>
      <Suspense fallback={<PiSplash />}>
        <ChatScreen key={threadId} threadId={threadId} />
      </Suspense>
    </ClientOnly>
  );
}

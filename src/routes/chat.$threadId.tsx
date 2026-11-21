import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

import { PiSplash } from "@/components/pi/PiSplash";

// The chat reads this phone's saved history, so it renders only in the browser.
const ChatScreen = lazy(() => import("@/components/pi/ChatScreen"));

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
  return (
    <ClientOnly fallback={<PiSplash />}>
      <Suspense fallback={<PiSplash />}>
        <ChatScreen key={threadId} threadId={threadId} />
      </Suspense>
    </ClientOnly>
  );
}

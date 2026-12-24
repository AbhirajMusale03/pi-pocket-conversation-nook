import { ClientOnly, createFileRoute, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";

import { GreetingSanctuary } from "@/components/pi/GreetingSanctuary";
import { PiSplash } from "@/components/pi/PiSplash";
import { getLoadedChatScreen, preloadChatScreen } from "@/lib/pi/chat-screen-loader";
import { ensureEternalThread, ETERNAL_THREAD_ID } from "@/lib/pi/storage";

// The chat reads this phone's saved history, so it renders only in the browser.
const LazyChatScreen = lazy(async () => {
  const Chat = await preloadChatScreen();
  return { default: Chat };
});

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
  const { threadId: routeThreadId } = Route.useParams();
  const navigate = useNavigate();
  // Every visit opens the same single timeless conversation, never a chat list.
  const threadId = ETERNAL_THREAD_ID;
  const [entered, setEntered] = useState(false);
  const [Chat, setChat] = useState<ComponentType<{ threadId: string }> | null>(
    () => getLoadedChatScreen() ?? null,
  );

  useEffect(() => {
    let alive = true;
    void preloadChatScreen().then((component) => {
      if (alive) setChat(() => component);
    });
    return () => {
      alive = false;
    };
  }, []);

  const enterSanctuary = () => {
    ensureEternalThread();
    if (routeThreadId !== ETERNAL_THREAD_ID) {
      void navigate({ to: "/chat/$threadId", params: { threadId: ETERNAL_THREAD_ID }, replace: true });
    }
    setEntered(true);
  };

  if (!entered) {
    return (
      <ClientOnly fallback={<PiSplash />}>
        <GreetingSanctuary onEnter={enterSanctuary} />
      </ClientOnly>
    );
  }
  return (
    <ClientOnly fallback={<PiSplash />}>
      {Chat ? (
        <Chat key={threadId} threadId={threadId} />
      ) : (
        <Suspense fallback={<PiSplash />}>
          <LazyChatScreen key={threadId} threadId={threadId} />
        </Suspense>
      )}
    </ClientOnly>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { nanoid } from "nanoid";
import { useEffect, useState } from "react";

import { PiSplash } from "@/components/pi/PiSplash";
import { preloadChatScreen } from "@/lib/pi/chat-screen-loader";
import { getThreads } from "@/lib/pi/storage";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pi, Your Personal Ai — Abhiraj's Private Companion" },
      {
        name: "description",
        content: "Pi is Abhiraj's warm, caring personal AI companion and protective older brother.",
      },
      { property: "og:title", content: "Pi, Your Personal Ai" },
      { property: "og:description", content: "Abhiraj's private, deeply caring AI companion 🤍" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const SPLASH_MS = 600;
const FADE_MS = 160;

function latestThreadId(): string {
  const [latest] = [...getThreads()].sort((a, b) => b.updatedAt - a.updatedAt);
  return latest?.id ?? nanoid(10);
}

/**
 * The sacred splash rests for just 0.6 seconds, then opens the greeting for the latest chat.
 * Session restore runs separately in the background; launch never waits on the network.
 */
function Index() {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    void preloadChatScreen();
    const fade = window.setTimeout(() => setLeaving(true), SPLASH_MS - FADE_MS);
    const go = window.setTimeout(() => {
      void navigate({ to: "/chat/$threadId", params: { threadId: latestThreadId() }, replace: true });
    }, SPLASH_MS);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(go);
    };
  }, [navigate]);

  return <PiSplash leaving={leaving} />;
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { nanoid } from "nanoid";
import { useEffect, useState } from "react";

import { PiSplash } from "@/components/pi/PiSplash";
import { supabase } from "@/integrations/supabase/client";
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

const SPLASH_MS = 1000;
const FADE_MS = 250;

function latestThreadId(): string {
  const [latest] = [...getThreads()].sort((a, b) => b.updatedAt - a.updatedAt);
  return latest?.id ?? nanoid(10);
}

/**
 * The sacred splash rests for exactly one second, then opens the greeting for the most recent chat.
 * Session restore runs in the background; the launch never waits on the network.
 */
function Index() {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().catch(() => null);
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

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { nanoid } from "nanoid";
import { useEffect, useRef, useState } from "react";

import { PiSplash } from "@/components/pi/PiSplash";
import { supabase } from "@/integrations/supabase/client";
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

const SPLASH_MS = 2400;
const FADE_MS = 600;

function latestThreadId(): string {
  const [latest] = [...getThreads()].sort((a, b) => b.updatedAt - a.updatedAt);
  return latest?.id ?? nanoid(10);
}

/**
 * The sacred splash rests for a moment, then opens the most recent chat (or a new page).
 * Waiting on getSession lets a Google sign-in redirect finish before the URL changes.
 */
function Index() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const rest = new Promise((resolve) => window.setTimeout(resolve, SPLASH_MS));
    const session = supabase.auth.getSession().catch(() => null);
    void Promise.all([rest, session]).then(() => {
      setLeaving(true);
      window.setTimeout(() => {
        void navigate({ to: "/chat/$threadId", params: { threadId: latestThreadId() }, replace: true });
      }, FADE_MS);
    });
  }, [navigate]);

  return <PiSplash leaving={leaving} />;
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { nanoid } from "nanoid";
import { useEffect, useRef } from "react";

import { PiSplash } from "@/components/pi/PiSplash";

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

/** Opening the app starts a fresh chat; saved chats live in the chat list. */
function Index() {
  const navigate = useNavigate();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void navigate({ to: "/chat/$threadId", params: { threadId: nanoid(10) }, replace: true });
  }, [navigate]);

  return <PiSplash />;
}

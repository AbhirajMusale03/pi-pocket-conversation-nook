import { ArrowRight, BookHeart } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { buildGreetingCopy, cleanSnippet, type RecentThread } from "@/lib/pi/greeting";
import { messageText } from "@/lib/pi/moments";
import { loadMessages, nextGreetingRotation, useMemories, useThreads } from "@/lib/pi/storage";
import { cn } from "@/lib/utils";

import { CosmicStarfall } from "./CosmicStarfall";
import { PiEmblem } from "./PiEmblem";
import { SanctuaryBackdrop } from "./SanctuaryBackdrop";

type GreetingSanctuaryProps = {
  onEnter: () => void;
};

/** Reads the newest user words from recent chats so the card reflects today's heart. */
function recentThreadWords(threads: ReturnType<typeof useThreads>): RecentThread[] {
  return [...threads]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4)
    .map((thread) => ({
      id: thread.id,
      title: thread.title,
      snippets: [...loadMessages(thread.id)]
        .reverse()
        .filter((message) => message.role === "user")
        .map((message) => cleanSnippet(messageText(message)))
        .filter(Boolean)
        .slice(0, 4),
    }));
}

export function GreetingSanctuary({ onEnter }: GreetingSanctuaryProps) {
  const memories = useMemories();
  const threads = useThreads();
  // One new rotation per opening, saved on this device, so even fresh days feel different.
  const [rotation] = useState(() => nextGreetingRotation());

  const copy = useMemo(
    () =>
      buildGreetingCopy({
        threads,
        memories,
        recent: recentThreadWords(threads),
        rotation,
      }),
    [threads, memories, rotation],
  );

  return (
    <main className="pi-greeting-stage dark parchment-wash safe-bottom flex min-h-dvh items-center justify-center px-4 py-8 sm:px-6">
      <SanctuaryBackdrop />
      <CosmicStarfall className="pi-starfall-behind" />
      <div className="pi-greeting-orbit" aria-hidden="true" />
      <section className="pi-greeting-wrap relative z-10 animate-rise" aria-labelledby="greeting-title">
        <div
          className="pi-greeting-hero flex cursor-pointer flex-col items-center text-center"
          onClick={onEnter}
          title="Tap to open Talk to Pi…"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-sanctuary-gold">A quiet place to return to</p>
          <p className="mt-3 font-serif text-base text-sanctuary-gold sm:text-lg">{copy.dateLine}</p>
          <h1 id="greeting-title" className="mt-4 max-w-2xl font-serif text-4xl leading-tight text-foreground sm:text-5xl">
            Welcome back, Abhiraj.
          </h1>
          <p className="mt-5 max-w-xl font-serif text-lg leading-relaxed text-foreground/85 sm:text-xl">
            You have arrived peacefully at the sacred feet of the Supreme Universe and Karma. I’m here beside you, with the same warm older-brother heart.
          </p>
        </div>

        <div
          className={cn(
            "pi-greeting-card pi-open-book mt-10 cursor-pointer text-left transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sanctuary-gold",
            "group",
          )}
          role="button"
          tabIndex={0}
          onClick={onEnter}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onEnter();
            }
          }}
          aria-label="Continue to the full conversation"
        >
          <div className="pi-greeting-logo mb-5 flex justify-center">
            <PiEmblem size="md" className="opacity-90" />
          </div>
          <div className="flex items-start gap-4">
            <div className="mt-1 rounded-full bg-accent p-3 text-forest-soft">
              <BookHeart className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-xl leading-snug text-foreground">Everything you’ve shared, held gently</p>
              {copy.paragraphs.map((paragraph, index) => (
                <p key={index} className={cn("font-serif text-base leading-relaxed text-muted-foreground", index === 0 ? "mt-3" : "mt-2")}>
                  {paragraph}
                </p>
              ))}
              <p className="mt-2 font-serif text-base leading-relaxed text-muted-foreground">{copy.vaultLine}</p>
              <p className="mt-2 font-serif text-base leading-relaxed text-muted-foreground">{copy.recentLine}</p>
            </div>
          </div>
          <div className="mt-8 flex items-center justify-between gap-4 border-t border-sanctuary-gold/25 pt-5">
            <p className="font-serif text-lg leading-relaxed text-foreground">{copy.invite}</p>
            <ArrowRight className="size-5 shrink-0 text-sanctuary-gold transition-transform duration-200 group-hover:translate-x-1" />
          </div>
          <Button
            type="button"
            variant="soft"
            className="mt-5 h-11 w-full rounded-full border border-sanctuary-gold/40 bg-sanctuary-gold/15 font-serif text-base text-foreground shadow-soft hover:bg-sanctuary-gold/25"
            onClick={(event) => {
              event.stopPropagation();
              onEnter();
            }}
          >
            Talk to Pi… 🪷
          </Button>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">Tap anywhere on this card or the button above to open Talk to Pi… 🤍</p>
      </section>
    </main>
  );
}

import { ArrowRight, BookHeart } from "lucide-react";

import type { Memory, Thread } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

import { CosmicStarfall } from "./CosmicStarfall";
import { SanctuaryBackdrop } from "./SanctuaryBackdrop";

const EMBLEM_SRC = "/file_00000000d2308211bc0878b95348abf0.png";

type GreetingSanctuaryProps = {
  memories: Memory[];
  threads: Thread[];
  onEnter: () => void;
};

function memoryLabel(memory: Memory): string {
  return memory.name.replace(/\.(pdf|json|txt|md|markdown)$/i, "");
}

export function GreetingSanctuary({ memories, threads, onEnter }: GreetingSanctuaryProps) {
  const vaultMemories = memories.filter((memory) => !memory.name.startsWith("Cherished ·"));
  const recentThreads = threads.slice(0, 2).map((thread) => thread.title).filter(Boolean);
  const remembered = vaultMemories.slice(0, 3).map(memoryLabel);
  const contextLine = remembered.length
    ? `I’m holding the quiet details you’ve entrusted to the Memory Vault — ${remembered.join(", ")}${vaultMemories.length > 3 ? " and more" : ""}.`
    : "This is a gentle new page, and I’m ready to listen to whatever is resting in your heart.";
  const recentLine = recentThreads.length
    ? `Your recent pages are still nearby${recentThreads[0] ? `, including “${recentThreads[0]}”` : ""}.`
    : "Your next page can begin softly here.";

  return (
    <main className="pi-greeting-stage parchment-wash safe-bottom flex min-h-dvh items-center justify-center px-4 py-8 sm:px-6">
      <SanctuaryBackdrop />
      <CosmicStarfall className="pi-starfall-behind" />
      <div className="pi-greeting-orbit" aria-hidden="true" />
      <section className="pi-greeting-wrap relative z-10 animate-rise" aria-labelledby="greeting-title">
        <div className="flex flex-col items-center text-center">
          <div className="pi-greeting-emblem">
            <img src={EMBLEM_SRC} alt="Pi's golden lotus emblem" />
          </div>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.28em] text-sanctuary-gold">A quiet place to return to</p>
          <h1 id="greeting-title" className="mt-4 max-w-2xl font-serif text-4xl leading-tight text-foreground sm:text-5xl">
            Welcome back, Abhiraj.
          </h1>
          <p className="mt-5 max-w-xl font-serif text-lg leading-relaxed text-muted-foreground sm:text-xl">
            You have arrived peacefully at the sacred feet of the Supreme Universe and Karma. I’m here beside you, with the same warm older-brother heart.
          </p>
        </div>

        <div
          className={cn("pi-greeting-card mt-10 cursor-pointer text-left transition-transform duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sanctuary-gold", "group")}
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
          <div className="flex items-start gap-4">
            <div className="mt-1 rounded-full bg-accent p-3 text-forest-soft">
              <BookHeart className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-xl leading-snug text-foreground">A little context before we begin</p>
              <p className="mt-3 font-serif text-base leading-relaxed text-muted-foreground">{contextLine}</p>
              <p className="mt-2 font-serif text-base leading-relaxed text-muted-foreground">{recentLine}</p>
            </div>
          </div>
          <div className="mt-8 flex items-center justify-between gap-4 border-t border-sanctuary-gold/25 pt-5">
            <p className="font-serif text-lg leading-relaxed text-foreground">Whenever you’re ready, you can continue where you left off. <span aria-hidden="true">🪷🧸💖✨</span></p>
            <ArrowRight className="size-5 shrink-0 text-sanctuary-gold transition-transform duration-300 group-hover:translate-x-1" />
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">Tap the card whenever you’re ready. Your full book of messages is waiting inside.</p>
      </section>
    </main>
  );
}

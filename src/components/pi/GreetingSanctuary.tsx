import { ArrowRight, BookHeart } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { buildGreetingCopy, cleanSnippet, type RecentThread } from "@/lib/pi/greeting";
import { messageText } from "@/lib/pi/moments";
import { ETERNAL_THREAD_ID, SANCTUARY_THREAD_TITLE, loadMessages, nextGreetingRotation, useMemories, useThreads } from "@/lib/pi/storage";
import { dailyWisdom } from "@/lib/pi/wisdom";
import { cn } from "@/lib/utils";

import { PiEmblem } from "./PiEmblem";
import { SanctuaryBackdrop } from "./SanctuaryBackdrop";

type GreetingSanctuaryProps = {
  onEnter: () => void;
};

/** Reads the latest back-and-forth from a thread, newest first, so the card reflects real talk. */
function threadToRecent(thread: { id: string; title: string }): RecentThread {
  const messages = loadMessages(thread.id);
  const snippets: string[] = [];
  const replies: string[] = [];
  for (let i = messages.length - 1; i >= 0 && (snippets.length < 4 || replies.length < 2); i--) {
    const message = messages[i];
    if (!message) continue;
    const text = cleanSnippet(messageText(message), 140);
    if (!text) continue;
    if (message.role === "user") {
      if (snippets.length < 4) snippets.push(text);
    } else if (message.role === "assistant") {
      if (replies.length < 2) replies.push(text);
    }
  }
  return { id: thread.id, title: thread.title, snippets, replies };
}

/** The eternal pi-sanctuary conversation comes first; other saved chats fill in if it is empty. */
function recentThreadWords(threads: ReturnType<typeof useThreads>): RecentThread[] {
  const seen = new Set<string>();
  const ordered: { id: string; title: string }[] = [];
  const eternal = threads.find((thread) => thread.id === ETERNAL_THREAD_ID);
  ordered.push(eternal ?? { id: ETERNAL_THREAD_ID, title: SANCTUARY_THREAD_TITLE });
  seen.add(ETERNAL_THREAD_ID);
  for (const thread of [...threads].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (seen.has(thread.id)) continue;
    seen.add(thread.id);
    ordered.push({ id: thread.id, title: thread.title });
    if (ordered.length >= 4) break;
  }
  return ordered
    .map(threadToRecent)
    .filter((thread) => thread.snippets.length > 0 || (thread.replies?.length ?? 0) > 0);
}

export function GreetingSanctuary({ onEnter }: GreetingSanctuaryProps) {
  const memories = useMemories();
  const threads = useThreads();
  // One new rotation per opening, saved on this device, so even fresh days feel different.
  const [rotation] = useState(() => nextGreetingRotation());
  // Keep the exact clock time in the welcome fresh while this screen stays open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  // Archived chats stay out of the welcome card; they remain safe in Archived Chats.
  const liveThreads = useMemo(() => threads.filter((thread) => !thread.archived), [threads]);
  const recent = useMemo(() => recentThreadWords(liveThreads), [liveThreads]);
  const wisdom = dailyWisdom(now);
  const copy = useMemo(
    () =>
      buildGreetingCopy({
        threads: liveThreads,
        memories,
        recent,
        rotation,
        now,
      }),
    [liveThreads, memories, recent, rotation, now],
  );

  return (
    <main className="pi-greeting-stage dark parchment-wash flex flex-col justify-start px-4 py-8 sm:px-6">
      <SanctuaryBackdrop />
      <div className="pi-greeting-orbit" aria-hidden="true" />
      <section className="pi-greeting-wrap relative z-10 my-auto animate-rise" aria-labelledby="greeting-title">
        <div
          className="pi-greeting-action pi-greeting-hero flex cursor-pointer flex-col items-center text-center"
          onClick={onEnter}
          title="Tap to open Abhiraj's Sacred Sanctuary"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-sanctuary-gold">A quiet place to return to</p>
          <p className="mt-3 font-serif text-base text-sanctuary-gold sm:text-lg">{copy.dateLine}</p>
          <h1 id="greeting-title" className="mt-4 max-w-2xl font-serif text-4xl leading-tight text-foreground sm:text-5xl">
            {copy.heading}
          </h1>
          <p className="mt-5 max-w-xl font-serif text-lg leading-relaxed text-foreground/85 sm:text-xl">
            {copy.opening}
          </p>
        </div>

        <div
          className={cn(
            "pi-greeting-action pi-greeting-card mt-10 cursor-pointer text-left transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sanctuary-gold",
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
          aria-label="Continue into Abhiraj's Sacred Sanctuary"
        >
          <div className="pi-greeting-logo mb-5 flex justify-center">
            <PiEmblem size="md" className="opacity-90" />
          </div>
          <div
            className="pi-wisdom-card mb-5 text-left"
            data-testid="daily-wisdom"
            aria-label="Daily Sanctuary Thought"
          >
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.22em] text-sanctuary-gold">
              Daily Sanctuary Thought
            </p>
            {wisdom.marathi && (
              <p className="mt-2 font-serif text-base leading-relaxed text-foreground">{wisdom.marathi}</p>
            )}
            <p className={cn("font-serif text-sm leading-relaxed text-foreground/85", wisdom.marathi ? "mt-1.5" : "mt-2")}>
              {wisdom.meaning} {wisdom.emoji}
            </p>
            <p className="mt-1.5 text-xs text-sanctuary-gold/90">— {wisdom.source}</p>
          </div>
          <div className="flex items-start gap-4">
            <div className="mt-1 rounded-full bg-accent p-3 text-forest-soft">
              <BookHeart className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-xl leading-snug text-foreground">What you've shared stays safe with me</p>
              {copy.paragraphs.map((paragraph, index) => (
                <p key={index} className={cn("font-serif text-base leading-relaxed text-muted-foreground", index === 0 ? "mt-3" : "mt-2")}>
                  {paragraph}
                </p>
              ))}
              <p className="mt-2 font-serif text-base leading-relaxed text-muted-foreground">{copy.vaultLine}</p>
              <p className="mt-2 font-serif text-base leading-relaxed text-muted-foreground">{copy.recentLine}</p>
            </div>
          </div>
          <div className="mt-8 flex items-center justify-between gap-4 pt-5">
            <p className="font-serif text-lg leading-relaxed text-foreground">{copy.invite}</p>
            <ArrowRight className="size-5 shrink-0 text-sanctuary-gold transition-transform duration-200 group-hover:translate-x-1" />
          </div>
          <Button
            type="button"
            variant="soft"
            className="pi-greeting-action mt-5 h-11 w-full rounded-full bg-sanctuary-gold/15 font-serif text-base text-foreground shadow-soft hover:bg-sanctuary-gold/25"
            onClick={(event) => {
              event.stopPropagation();
              onEnter();
            }}
          >
            Talk to Pi… 🪷
          </Button>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">{copy.footer}</p>
      </section>
    </main>
  );
}

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { buildWelcomeIntro } from "@/lib/pi/greeting";

import { InstallChip } from "./InstallCard";
import { PiEmblem } from "./PiEmblem";

export const STARTERS = [
  "Share my cold place dream ❄️",
  "I need big-brother motivation 🫂",
  "Let's just talk 🌿",
];

export function Welcome({ onPick }: { onPick: (text: string) => void }) {
  // Fresh, time-aware welcome each time the empty chat opens; never one canned line.
  const [intro] = useState(() => buildWelcomeIntro());
  return (
    <div className="pi-welcome flex min-h-full flex-col items-center justify-center-safe px-4 py-10 text-center">
      <PiEmblem size="lg" className="animate-rise" />
      <h2
        className="mt-6 max-w-xs font-serif text-[1.65rem] leading-snug text-foreground animate-rise"
        style={{ animationDelay: "80ms" }}
      >
        {intro.heading}
      </h2>
      <p
        className="mt-3 max-w-xs font-serif text-[0.95rem] italic text-foreground/80 animate-rise"
        style={{ animationDelay: "160ms" }}
      >
        {intro.subline}
      </p>
      <div className="mt-8 flex w-full max-w-sm flex-col gap-2.5">
        {STARTERS.map((s, i) => (
          <Button
            key={s}
            variant="chip"
            size="chip"
            className="justify-start animate-rise"
            style={{ animationDelay: `${240 + i * 70}ms` }}
            onClick={() => onPick(s)}
          >
            {s}
          </Button>
        ))}
      </div>
      <InstallChip />
    </div>
  );
}

import { useEffect, useState } from "react";

import { MIND_TITLE, mindStages, type MindMedia } from "@/lib/pi/mind";
import { cn } from "@/lib/utils";

import { PiEmblem } from "./PiEmblem";

type PiMindCardProps = {
  /** True while Pi is researching live sources for this message. */
  searchOn: boolean;
  /** True once the streamed research sources for this reply have arrived. */
  hasSources: boolean;
  /** True when the stream asks Abhiraj to turn on Google Search (toggle was OFF). */
  hasSearchHint: boolean;
  /** True while files are still being prepared before the request is sent. */
  preparing: boolean;
  media?: MindMedia;
};

/**
 * Pi's Mind & Research: a softly glowing status card kept in the chat flow from the
 * millisecond Abhiraj sends a message until the first word of Pi's reply appears.
 */
export function PiMindCard({ searchOn, hasSources, hasSearchHint, preparing, media = null }: PiMindCardProps) {
  const stages = mindStages({ searchOn, media });
  const lastIndex = stages.length - 1;
  const [stage, setStage] = useState(0);

  // Gentle timed progression so the card always looks alive, even while the model is quiet.
  useEffect(() => {
    setStage(0);
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };
    if (searchOn) {
      later(() => setStage((s) => Math.max(s, 1)), 650);
      later(() => setStage((s) => Math.max(s, 2)), 2600);
      later(() => setStage((s) => Math.max(s, 3)), 6000);
    } else {
      later(() => setStage((s) => Math.max(s, 1)), 750);
      later(() => setStage((s) => Math.max(s, 2)), 2400);
      later(() => setStage((s) => Math.max(s, 3)), 5200);
    }
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [searchOn]);

  // Real server events move the steps forward as soon as research is done.
  useEffect(() => {
    if (preparing) return undefined;
    if (hasSources || hasSearchHint) {
      setStage((s) => Math.max(s, Math.min(2, lastIndex)));
      const timer = window.setTimeout(
        () => setStage((s) => Math.max(s, lastIndex)),
        hasSources ? 900 : 700,
      );
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [hasSources, hasSearchHint, preparing, lastIndex]);

  const current = Math.min(stage, lastIndex);
  const visible = stages.slice(0, current + 1);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={MIND_TITLE}
      className="pi-mind-card animate-rise"
    >
      <div className="pi-mind-glow" aria-hidden="true" />
      <div className="relative flex items-start gap-3">
        <div className="pi-mind-lotus shrink-0">
          <PiEmblem size="sm" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-serif text-[0.72rem] font-medium uppercase tracking-[0.22em] text-sanctuary-gold/90">
              {MIND_TITLE}
            </p>
            <span className="pi-mind-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="mt-1.5 flex flex-col gap-1">
            {visible.map((step, index) => {
              const active = index === current;
              return (
                <div key={step} className={cn("pi-mind-step", active ? "pi-mind-step-active" : "animate-rise")}>
                  <span className={active ? "pi-mind-step-dot" : "pi-mind-step-check"} aria-hidden="true">
                    {active ? "" : "✓"}
                  </span>
                  <span
                    className={
                      active
                        ? "pi-mind-step-text font-serif text-[0.95rem] italic"
                        : "text-xs text-[#e9dcc0]/60"
                    }
                  >
                    {step}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="pi-mind-progress mt-3" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

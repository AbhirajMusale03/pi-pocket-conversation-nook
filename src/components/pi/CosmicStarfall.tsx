import { useEffect, useState, type CSSProperties } from "react";

import { cn } from "@/lib/utils";

type StarShape = "four" | "five";

type Star = {
  /** Curved 4-point sparkle or classic 5-point star. */
  kind: StarShape;
  /** 0 = gold to light gold, 1 = light gold to gold. */
  tone: 0 | 1;
  /** Horizontal position across the sky, in percent. */
  left: number;
  /** Star width and height, in CSS pixels. */
  size: number;
  /** One full fall, 18–30 seconds. */
  duration: number;
  /** Negative delay so every star starts part-way along its path. */
  delay: number;
  /** Gentle sideways drift across the whole fall, in pixels. */
  drift: number;
  breatheDuration: number;
  breatheDelay: number;
  /** Peak opacity for the soft breathing glow. */
  alpha: number;
};

const STAR_COUNT = 22;
const STAR_SEED = 20261224;
const FALL_MIN_SECONDS = 18;
const FALL_MAX_SECONDS = 30;

/** Small deterministic random generator so server and browser render the same sky. */
function makeRandom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STARS: Star[] = (() => {
  const random = makeRandom(STAR_SEED);
  return Array.from({ length: STAR_COUNT }, (_, index) => {
    const fivePoint = index % 5 < 2;
    const duration = FALL_MIN_SECONDS + random() * (FALL_MAX_SECONDS - FALL_MIN_SECONDS);
    return {
      kind: fivePoint ? "five" : "four",
      tone: random() < 0.5 ? 0 : 1,
      left: Number(Math.min(96, Math.max(4, ((index + 0.15 + random() * 0.7) / STAR_COUNT) * 100)).toFixed(2)),
      size: Number((fivePoint ? 6.5 + random() * 4.5 : 5.5 + random() * 4.5).toFixed(2)),
      duration: Number(duration.toFixed(2)),
      delay: Number((-random() * duration).toFixed(2)),
      drift: Number(((random() - 0.5) * 28).toFixed(1)),
      breatheDuration: Number((3.6 + random() * 3.4).toFixed(2)),
      breatheDelay: Number((-random() * 6).toFixed(2)),
      alpha: Number((0.42 + random() * 0.4).toFixed(2)),
    };
  });
})();

/**
 * Slow golden 4-point and 5-point starfall drawn with pure CSS transforms.
 * Every star moves on the GPU with translate3d and a soft opacity breath.
 * Pointer-inert, no canvas loop, no trails, no streaks and no flicker.
 */
export function CosmicStarfall({ className }: { className?: string }) {
  const isBackdrop = className?.split(/\s+/).includes("pi-starfall-backdrop") ?? false;
  const [lockedHeight, setLockedHeight] = useState<number | null>(null);

  // Backdrop stars lock to the full initial screen height in exact pixels once on mount,
  // so the mobile keyboard never shifts, resizes or squishes the falling stars.
  useEffect(() => {
    if (!isBackdrop) return;
    const lockedHeight = Math.max(window.innerHeight, window.screen.height);
    setLockedHeight(lockedHeight);
  }, [isBackdrop]);

  const lockedStyle: CSSProperties | undefined =
    isBackdrop && lockedHeight !== null
      ? {
          position: "fixed",
          top: 0,
          left: 0,
          width: "100vw",
          height: `${lockedHeight}px`,
          minHeight: `${lockedHeight}px`,
          pointerEvents: "none",
        }
      : undefined;

  return (
    <div className={cn("pi-starfall", className)} aria-hidden="true" style={lockedStyle}>
      {STARS.map((star, index) => (
        <span
          key={index}
          className="pi-star"
          data-kind={star.kind}
          data-tone={star.tone}
          style={
            {
              left: `${star.left}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              "--pi-star-duration": `${star.duration}s`,
              "--pi-star-delay": `${star.delay}s`,
              "--pi-star-drift": `${star.drift}px`,
              "--pi-star-breathe-duration": `${star.breatheDuration}s`,
              "--pi-star-breathe-delay": `${star.breatheDelay}s`,
              "--pi-star-alpha": `${star.alpha}`,
            } as CSSProperties
          }
        >
          <span className="pi-star-body" />
        </span>
      ))}
    </div>
  );
}

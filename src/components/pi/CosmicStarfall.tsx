import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

type Star = {
  /** Home position and gentle drift. */
  x: number;
  y: number;
  r: number;
  speed: number;
  sway: number;
  swaySpeed: number;
  phase: number;
  twinkleSpeed: number;
  twinklePhase: number;
  alpha: number;
  sprite: 0 | 1;
};

/** Soft radial glow once, reused for every star so the frame stays cheap at 120 FPS. */
function makeGlow(r: number, g: number, b: number): HTMLCanvasElement {
  const size = 64;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const center = size / 2;
  const glow = ctx.createRadialGradient(center, center, 0, center, center, center);
  glow.addColorStop(0, `rgba(${r},${g},${b},1)`);
  glow.addColorStop(0.18, `rgba(${r},${g},${b},0.82)`);
  glow.addColorStop(0.45, `rgba(${r},${g},${b},0.22)`);
  glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  return sprite;
}

/**
 * Gently falling golden stardust from the cosmos above.
 * Pointer-inert, DPR-aware, and drawn in one requestAnimationFrame loop.
 */
export function CosmicStarfall({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sprites = [makeGlow(255, 214, 128), makeGlow(255, 244, 214)] as const;
    let width = 1;
    let height = 1;
    let stars: Star[] = [];
    let raf = 0;
    let last = 0;

    const buildStars = () => {
      const count = Math.round(Math.min(120, Math.max(44, (width * height) / 14000)));
      const dust = Math.round(count * 0.55);
      stars = Array.from({ length: count + dust }, (_, index) => {
        const isDust = index >= count;
        return {
          x: Math.random() * width,
          y: Math.random() * height - height * 0.15,
          r: isDust ? 0.55 + Math.random() * 0.85 : 0.95 + Math.random() * 1.55,
          speed: isDust ? 7 + Math.random() * 15 : 11 + Math.random() * 24,
          sway: isDust ? 3 + Math.random() * 8 : 6 + Math.random() * 16,
          swaySpeed: 0.25 + Math.random() * 0.65,
          phase: Math.random() * Math.PI * 2,
          twinkleSpeed: 0.7 + Math.random() * 1.9,
          twinklePhase: Math.random() * Math.PI * 2,
          alpha: isDust ? 0.28 + Math.random() * 0.34 : 0.5 + Math.random() * 0.45,
          sprite: isDust ? 0 : (index % 3 === 0 ? 1 : 0),
        };
      });
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildStars();
    };

    const draw = (elapsed: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = "lighter";
      for (const star of stars) {
        const twinkle = 0.62 + 0.38 * Math.sin(elapsed * star.twinkleSpeed + star.twinklePhase);
        const x = star.x + Math.sin(elapsed * star.swaySpeed + star.phase) * star.sway;
        const size = star.r * 6;
        ctx.globalAlpha = star.alpha * twinkle;
        ctx.drawImage(sprites[star.sprite], x - size / 2, star.y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const elapsed = now / 1000;
      for (const star of stars) {
        star.y += star.speed * dt;
        if (star.y > height + 16) {
          star.y = -16;
          star.x = Math.random() * width;
        }
      }
      draw(elapsed);
      raf = requestAnimationFrame(step);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (reduceMotion.matches) {
        draw(performance.now() / 1000);
        return;
      }
      last = performance.now();
      raf = requestAnimationFrame(step);
    };

    resize();
    start();

    const observer = new ResizeObserver(() => {
      resize();
      if (reduceMotion.matches) draw(performance.now() / 1000);
    });
    observer.observe(canvas);
    reduceMotion.addEventListener("change", start);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      reduceMotion.removeEventListener("change", start);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={cn("pi-starfall", className)} />;
}

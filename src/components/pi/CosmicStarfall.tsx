import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

type Star = {
  /** 0 = delicate 4-point sparkle, 1 = 5-point golden star. */
  kind: 0 | 1;
  tone: 0 | 1;
  x: number;
  y: number;
  /** Outer star radius on screen, in CSS pixels. */
  radius: number;
  speed: number;
  sway: number;
  swaySpeed: number;
  swayPhase: number;
  twinkleSpeed: number;
  twinklePhase: number;
  scalePhase: number;
  rotation: number;
  rotationSpeed: number;
  alpha: number;
  dust: boolean;
};

const SPRITE_SIZE = 96;
const STAR_RADIUS = 26;

const TONES = [
  { top: "#FFD700", bottom: "#F5C767", aura: "255, 200, 70" },
  { top: "#F5C767", bottom: "#FFD700", aura: "245, 192, 92" },
] as const;

/** Curved 4-point sparkle (✨): four slender tips pinched at a soft waist. */
function traceFourPoint(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const waist = r * 0.22;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const tipAngle = -Math.PI / 2 + (i * Math.PI) / 2;
    const nextTipAngle = tipAngle + Math.PI / 2;
    const waistAngle = tipAngle + Math.PI / 4;
    const tipX = cx + Math.cos(tipAngle) * r;
    const tipY = cy + Math.sin(tipAngle) * r;
    const waistX = cx + Math.cos(waistAngle) * waist;
    const waistY = cy + Math.sin(waistAngle) * waist;
    const nextX = cx + Math.cos(nextTipAngle) * r;
    const nextY = cy + Math.sin(nextTipAngle) * r;
    if (i === 0) ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(waistX, waistY, nextX, nextY);
  }
  ctx.closePath();
}

/** Classic 5-point star with a plump, gentle waist. */
function traceFivePoint(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const inner = r * 0.42;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? r : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Pre-render one golden star with its warm aura so each frame stays cheap at 120 FPS. */
function makeStarSprite(kind: 0 | 1, tone: 0 | 1): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const center = SPRITE_SIZE / 2;
  const { top, bottom, aura } = TONES[tone];

  // Warm celestial aura — pure gold, never white.
  const halo = ctx.createRadialGradient(center, center, STAR_RADIUS * 0.1, center, center, SPRITE_SIZE / 2);
  halo.addColorStop(0, `rgba(${aura},0.5)`);
  halo.addColorStop(0.32, `rgba(${aura},0.24)`);
  halo.addColorStop(0.68, `rgba(${aura},0.07)`);
  halo.addColorStop(1, `rgba(${aura},0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

  // Soft golden edge glow under the star body.
  ctx.shadowColor = `rgba(${aura},0.95)`;
  ctx.shadowBlur = 9;
  const fill = ctx.createLinearGradient(
    center - STAR_RADIUS,
    center - STAR_RADIUS,
    center + STAR_RADIUS,
    center + STAR_RADIUS,
  );
  fill.addColorStop(0, top);
  fill.addColorStop(1, bottom);
  ctx.fillStyle = fill;
  if (kind === 0) traceFourPoint(ctx, center, center, STAR_RADIUS);
  else traceFivePoint(ctx, center, center, STAR_RADIUS);
  ctx.fill();
  // A second crisp fill keeps the star shape clean and delicate.
  ctx.shadowBlur = 0;
  ctx.fill();
  return sprite;
}

/**
 * Gently falling golden 4-point and 5-point stars with a soft aura.
 * Pointer-inert, DPR-aware, and drawn in one requestAnimationFrame loop.
 * It draws only star shapes — no lines, streaks or trails.
 */
export function CosmicStarfall({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sprites = [
      [makeStarSprite(0, 0), makeStarSprite(0, 1)],
      [makeStarSprite(1, 0), makeStarSprite(1, 1)],
    ] as const;
    let width = 1;
    let height = 1;
    let stars: Star[] = [];
    let raf = 0;
    let last = 0;

    const buildStars = () => {
      const base = Math.round(Math.min(70, Math.max(26, (width * height) / 17000)));
      const dustCount = Math.round(base * 0.75);
      stars = Array.from({ length: base + dustCount }, (_, index) => {
        const isDust = index >= base;
        const fivePoint = !isDust && index % 5 < 2;
        const kind: 0 | 1 = fivePoint ? 1 : 0;
        const sizeRoll = Math.random();
        const radius = isDust
          ? 1.1 + sizeRoll * 1.1
          : fivePoint
            ? 2.6 + sizeRoll * 3.0
            : 2.2 + sizeRoll * 3.6;
        return {
          kind,
          tone: Math.random() < 0.5 ? 0 : 1,
          x: Math.random() * width,
          y: Math.random() * (height + 40) - 20,
          radius,
          speed: isDust ? 3 + Math.random() * 6 : 4.5 + Math.random() * 10,
          sway: isDust ? 2 + Math.random() * 5 : 5 + Math.random() * 12,
          swaySpeed: 0.12 + Math.random() * 0.38,
          swayPhase: Math.random() * Math.PI * 2,
          twinkleSpeed: 0.45 + Math.random() * 1.35,
          twinklePhase: Math.random() * Math.PI * 2,
          scalePhase: Math.random() * Math.PI * 2,
          rotation: Math.random() * Math.PI * 2,
          rotationSpeed: isDust ? 0 : (Math.random() - 0.5) * (fivePoint ? 0.4 : 0.18),
          alpha: isDust ? 0.28 + Math.random() * 0.3 : 0.55 + Math.random() * 0.38,
          dust: isDust,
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
      ctx.globalCompositeOperation = "source-over";
      for (const star of stars) {
        const twinkle = 0.55 + 0.45 * Math.sin(elapsed * star.twinkleSpeed + star.twinklePhase);
        const pulse = 0.9 + 0.1 * Math.sin(elapsed * star.twinkleSpeed * 0.7 + star.scalePhase);
        const x = star.x + Math.sin(elapsed * star.swaySpeed + star.swayPhase) * star.sway;
        const y = star.y;
        const size = star.radius * (SPRITE_SIZE / STAR_RADIUS) * pulse;
        const sprite = sprites[star.kind][star.tone];
        ctx.globalAlpha = star.alpha * twinkle;
        if (star.rotationSpeed === 0) {
          ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
        } else {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(star.rotation + elapsed * star.rotationSpeed);
          ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const elapsed = now / 1000;
      for (const star of stars) {
        star.y += star.speed * dt;
        if (star.y > height + 24) {
          star.y = -24;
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

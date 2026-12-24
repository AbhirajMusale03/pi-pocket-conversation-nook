import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

type Star = {
  /** 0 = delicate 4-point sparkle, 1 = 5-point golden star. */
  kind: 0 | 1;
  tone: 0 | 1;
  /** Normalized position, so resizing never moves or re-rolls the stars. */
  x: number;
  y: number;
  /** Outer star radius on screen, in CSS pixels. */
  radius: number;
  alpha: number;
};

const SPRITE_SIZE = 96;
const STAR_RADIUS = 26;
const LAYOUT_SEED = 20261224;

const TONES = [
  { top: "#FFD700", bottom: "#F5C767", aura: "255, 200, 70" },
  { top: "#F5C767", bottom: "#FFD700", aura: "245, 192, 92" },
] as const;

/** Small deterministic random generator so the still sky never reshuffles. */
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

/** Pre-render one golden star with its warm aura so a single still frame is cheap. */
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
  halo.addColorStop(0, `rgba(${aura},0.38)`);
  halo.addColorStop(0.32, `rgba(${aura},0.18)`);
  halo.addColorStop(0.68, `rgba(${aura},0.05)`);
  halo.addColorStop(1, `rgba(${aura},0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

  // Soft golden edge glow under the star body.
  ctx.shadowColor = `rgba(${aura},0.9)`;
  ctx.shadowBlur = 8;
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
 * Stationary golden 4-point and 5-point stars with a soft aura.
 * Drawn once as a still frame — no falling motion, no trails, no flicker.
 * Pointer-inert, DPR-aware, and drawn in source-over so gold stays gold.
 */
export function CosmicStarfall({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const sprites = [
      [makeStarSprite(0, 0), makeStarSprite(0, 1)],
      [makeStarSprite(1, 0), makeStarSprite(1, 1)],
    ] as const;
    let width = 1;
    let height = 1;
    let stars: Star[] = [];

    const buildStars = () => {
      const random = makeRandom(LAYOUT_SEED);
      const base = Math.round(Math.min(64, Math.max(24, (width * height) / 19000)));
      const dustCount = Math.round(base * 0.8);
      stars = Array.from({ length: base + dustCount }, (_, index) => {
        const isDust = index >= base;
        const fivePoint = !isDust && index % 5 < 2;
        const kind: 0 | 1 = fivePoint ? 1 : 0;
        const sizeRoll = random();
        const radius = isDust
          ? 1 + sizeRoll * 1.1
          : fivePoint
            ? 2.4 + sizeRoll * 2.8
            : 2 + sizeRoll * 3.2;
        return {
          kind,
          tone: random() < 0.5 ? 0 : 1,
          x: random(),
          y: random(),
          radius,
          alpha: isDust ? 0.16 + random() * 0.22 : 0.34 + random() * 0.32,
        };
      });
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
      for (const star of stars) {
        const size = star.radius * (SPRITE_SIZE / STAR_RADIUS);
        const sprite = sprites[star.kind][star.tone];
        ctx.globalAlpha = star.alpha;
        ctx.drawImage(sprite, star.x * width - size / 2, star.y * height - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
    };

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const nextWidth = Math.max(1, rect.width);
      const nextHeight = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(nextWidth * dpr);
      const pixelHeight = Math.round(nextHeight * dpr);
      if (canvas.width === pixelWidth && canvas.height === pixelHeight && stars.length > 0) {
        width = nextWidth;
        height = nextHeight;
        draw();
        return;
      }
      width = nextWidth;
      height = nextHeight;
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildStars();
      draw();
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={cn("pi-starfall", className)} />;
}

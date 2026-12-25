import { useEffect } from "react";

import { CosmicStarfall } from "./CosmicStarfall";

export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

/**
 * True visual dead-center of the Golden 'ॐ' artwork: centered horizontally and
 * lifted to 20% vertically so it sits squarely in the true visual eye-level center of the screen.
 */
export const COSMIC_OM_ANCHOR = "50% 20%";

/** Locks the backdrop to the full screen height measured in pixels once, never on keyboard events. */
function fullScreenHeightPx(): number {
  const screenHeight = typeof window.screen?.height === "number" ? window.screen.height : 0;
  return Math.round(
    Math.max(
      window.innerHeight || 0,
      document.documentElement.clientHeight || 0,
      window.visualViewport?.height || 0,
      screenHeight,
      1,
    ),
  );
}

/** Full-bleed sacred Om artwork with a gentle lower reading gradient and golden starfall. */
export function SanctuaryBackdrop() {
  // Capture the full screen height in exact pixels once on app open, and update it
  // only on orientation change. The mobile keyboard can never resize or shift it.
  useEffect(() => {
    const root = document.documentElement;
    const lockFullHeight = () => {
      root.style.setProperty("--pi-full-h", `${fullScreenHeightPx()}px`);
    };
    let frame = 0;
    const onOrientationChange = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(lockFullHeight);
    };
    lockFullHeight();
    window.addEventListener("orientationchange", onOrientationChange);
    window.screen.orientation?.addEventListener("change", onOrientationChange);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("orientationchange", onOrientationChange);
      window.screen.orientation?.removeEventListener("change", onOrientationChange);
    };
  }, []);

  return (
    <div
      className="pi-sanctuary-backdrop"
      style={{ ["--pi-om-anchor" as string]: COSMIC_OM_ANCHOR }}
      aria-hidden="true"
    >
      <div className="pi-cosmic-om" />
      <div className="pi-sacred-veil" />
      <CosmicStarfall className="pi-starfall-backdrop" />
      <div className="pi-sanctuary-aura" />
    </div>
  );
}

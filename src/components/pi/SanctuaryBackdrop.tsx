import { useEffect } from "react";

import { CosmicStarfall } from "./CosmicStarfall";

export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

/** Full-bleed sacred Om artwork with a gentle lower reading gradient and golden starfall. */
export function SanctuaryBackdrop() {
  // Capture the full screen height in exact pixels once on app open, and update it
  // only on orientation change. The mobile keyboard can never resize or shift it.
  useEffect(() => {
    const lockFullHeight = () => {
      const fullH = Math.max(window.innerHeight, window.screen.height);
      document.documentElement.style.setProperty("--pi-full-h", `${fullH}px`);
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
    <div className="pi-sanctuary-backdrop" aria-hidden="true">
      <div className="pi-cosmic-om" />
      <div className="pi-sacred-veil" />
      <CosmicStarfall className="pi-starfall-backdrop" />
      <div className="pi-sanctuary-aura" />
    </div>
  );
}

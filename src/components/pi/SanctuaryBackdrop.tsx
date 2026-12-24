import { useEffect, useRef } from "react";

import { CosmicStarfall } from "./CosmicStarfall";

export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

/** Full-bleed sacred Om artwork with a gentle lower reading gradient and golden starfall. */
export function SanctuaryBackdrop() {
  const backdropRef = useRef<HTMLDivElement>(null);

  // Lock the artwork to the full viewport height before any keyboard opens. Re-measure
  // only when the screen turns or the width changes, so the mobile keyboard and browser
  // bars can never resize, squish or push the Golden Om.
  useEffect(() => {
    const node = backdropRef.current;
    if (!node) return;
    let lockedWidth = window.innerWidth;
    let lockedHeight = window.innerHeight;
    const apply = () => {
      node.style.setProperty("--pi-backdrop-height", `${Math.round(lockedHeight)}px`);
    };
    const relock = () => {
      if (window.innerWidth === lockedWidth) return;
      lockedWidth = window.innerWidth;
      lockedHeight = window.innerHeight;
      apply();
    };
    apply();
    window.addEventListener("resize", relock);
    window.addEventListener("orientationchange", relock);
    return () => {
      window.removeEventListener("resize", relock);
      window.removeEventListener("orientationchange", relock);
    };
  }, []);

  return (
    <div ref={backdropRef} className="pi-sanctuary-backdrop" aria-hidden="true">
      <div className="pi-cosmic-om" />
      <div className="pi-sacred-veil" />
      <CosmicStarfall className="pi-starfall-backdrop" />
    </div>
  );
}

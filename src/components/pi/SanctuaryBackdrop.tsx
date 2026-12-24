import { useEffect, useState, type CSSProperties } from "react";

import { CosmicStarfall } from "./CosmicStarfall";

export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

/** Full-bleed sacred Om artwork with a gentle lower reading gradient and golden starfall. */
export function SanctuaryBackdrop() {
  const [lockedHeight, setLockedHeight] = useState<number | null>(null);

  // Capture the full initial screen height in exact pixels once on mount.
  // Opening or closing the mobile keyboard never changes it by even 1 pixel.
  useEffect(() => {
    const lockedHeight = Math.max(window.innerHeight, window.screen.height);
    setLockedHeight(lockedHeight);
  }, []);

  const lockedStyle: CSSProperties | undefined =
    lockedHeight === null
      ? undefined
      : {
          position: "fixed",
          top: 0,
          left: 0,
          width: "100vw",
          height: `${lockedHeight}px`,
          minHeight: `${lockedHeight}px`,
          pointerEvents: "none",
        };

  return (
    <div className="pi-sanctuary-backdrop" aria-hidden="true" style={lockedStyle}>
      <div className="pi-cosmic-om" style={lockedStyle} />
      <div className="pi-sacred-veil" />
      <CosmicStarfall className="pi-starfall-backdrop" />
    </div>
  );
}

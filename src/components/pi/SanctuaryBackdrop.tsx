import { CosmicStarfall } from "./CosmicStarfall";

export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

/** Full-bleed sacred Om artwork with a gentle lower reading gradient and golden starfall. */
export function SanctuaryBackdrop() {
  return (
    <div className="pi-sanctuary-backdrop" aria-hidden="true">
      <div className="pi-cosmic-om" />
      <div className="pi-sacred-veil" />
      <CosmicStarfall className="pi-starfall-backdrop" />
    </div>
  );
}

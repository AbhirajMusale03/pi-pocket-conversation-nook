export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

/** Full-bleed sacred Om artwork with a gentle lower reading gradient. */
export function SanctuaryBackdrop() {
  return (
    <div className="pi-sanctuary-backdrop" aria-hidden="true">
      <div className="pi-cosmic-om" />
      <div className="pi-sacred-veil" />
    </div>
  );
}

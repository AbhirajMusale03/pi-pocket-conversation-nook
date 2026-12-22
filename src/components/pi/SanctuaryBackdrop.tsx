import { useSacredPhoto } from "@/lib/pi/storage";

export const COSMIC_OM_SRC = "/pi-cosmic-om.png";

export function SanctuaryBackdrop() {
  const photo = useSacredPhoto();
  return (
    <div className="pi-sanctuary-backdrop" aria-hidden="true">
      {photo ? (
        <img className="pi-sacred-image" src={photo} alt="" />
      ) : (
        <div className="pi-cosmic-om" />
      )}
      <div className="pi-sacred-veil" />
    </div>
  );
}

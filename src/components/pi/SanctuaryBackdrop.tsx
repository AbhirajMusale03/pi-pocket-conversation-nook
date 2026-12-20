import { useSacredPhoto } from "@/lib/pi/storage";

const BUDDHA_SRC = "/file_0000000043648211b1edb6aa1523da65.png";

export function SanctuaryBackdrop() {
  const photo = useSacredPhoto();
  return (
    <div className="pi-sanctuary-backdrop" aria-hidden="true">
      <img className="pi-sacred-image" src={photo || BUDDHA_SRC} alt="" />
      <div className="pi-sacred-veil" />
      <div className="pi-sacred-motes">
        {Array.from({ length: 28 }, (_, index) => <span key={index} />)}
      </div>
    </div>
  );
}
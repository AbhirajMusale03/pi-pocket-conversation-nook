import buddha from '@/assets/golden-buddha.jpg.asset.json';
import { useSacredPhoto } from '@/lib/pi/storage';

export function SanctuaryBackdrop() {
  const photo = useSacredPhoto();
  return <div className="pi-sanctuary-backdrop" aria-hidden="true">
    <img className="pi-sacred-image" src={photo || buddha.url} alt="" />
    <div className="pi-sacred-veil" />
    <div className="pi-sacred-motes">{Array.from({ length: 10 }, (_, i) => <span key={i}>{i % 4 === 0 ? '❀' : '·'}</span>)}</div>
  </div>;
}
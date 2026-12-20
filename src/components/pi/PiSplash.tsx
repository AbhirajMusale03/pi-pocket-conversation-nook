const EMBLEM_SRC = "/file_00000000d2308211bc0878b95348abf0.png";

export function PiSplash() {
  return (
    <div className="pi-sacred-splash flex h-dvh flex-col items-center justify-center gap-5">
      <div className="pi-splash-emblem">
        <img src={EMBLEM_SRC} alt="Pi's golden lotus emblem" />
      </div>
      <p className="font-serif text-sm italic text-white/85">A quiet light is waiting for you</p>
    </div>
  );
}

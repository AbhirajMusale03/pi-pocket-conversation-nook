import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { TEXT_SIZES, updateSettings, useSettings } from "@/lib/pi/storage";

export function ReadingControls() {
  const settings = useSettings();
  return <div className="space-y-4">
    <div className="flex items-center justify-between text-sm"><span>Text Size</span><span className="text-muted-foreground">{settings.textSize}px</span></div>
    <div className="grid grid-cols-2 gap-2">{Object.entries(TEXT_SIZES).map(([label, value]) => <Button key={label} variant={settings.textSize === value ? "default" : "outline"} size="sm" onClick={() => updateSettings({ textSize: value })}>{label}</Button>)}</div>
    <Slider aria-label="Reading text size" min={15} max={22} step={0.5} value={[settings.textSize]} onValueChange={values => { const size = values[0]; if (size !== undefined) updateSettings({ textSize: size }); }} />
  </div>;
}

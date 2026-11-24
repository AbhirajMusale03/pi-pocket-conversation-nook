import { exportBackup } from "./storage";

/** Downloads every chat and memory as one JSON file. */
export function downloadBackup() {
  const blob = new Blob([JSON.stringify(exportBackup(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pi-memories-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

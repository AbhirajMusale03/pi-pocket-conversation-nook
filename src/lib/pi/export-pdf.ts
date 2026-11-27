import { exportBackup, loadMemories } from "./storage";
/** Rasterized text pages preserve browser-rendered Unicode, emoji and Devanagari. */
export async function downloadMemoriesPdf() {
  await loadMemories();
  const { jsPDF } = await import("jspdf");
  const backup = exportBackup();
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const canvas = document.createElement("canvas"); canvas.width = 1240; canvas.height = 1754;
  const context = canvas.getContext("2d"); if (!context) throw new Error("PDF export is unavailable on this device.");
  const ctx: CanvasRenderingContext2D = context;
  const styles = getComputedStyle(document.documentElement);
  const paper = styles.getPropertyValue("--pdf-paper").trim();
  const ink = styles.getPropertyValue("--pdf-ink").trim();
  const accent = styles.getPropertyValue("--pdf-accent").trim();
  let page = 0; let y = 150;
  function reset() {
    ctx.fillStyle = paper; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = accent; ctx.font = "36px Lora, Georgia, serif"; ctx.fillText("Pi, Your Personal Ai", 90, 84);
    ctx.font = "20px Inter, sans-serif"; ctx.fillText("Abhiraj’s memories · " + backup.exportedAt.slice(0, 10), 90, 116);
    ctx.fillStyle = ink; ctx.font = "27px Lora, Georgia, serif"; y = 170;
  }
  function finish() {
    ctx.fillStyle = accent; ctx.font = "20px Inter, sans-serif"; ctx.fillText(String(++page), 600, 1690);
    if (page > 1) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.86), "JPEG", 0, 0, 595.28, 841.89, undefined, "FAST");
  }
  async function line(text: string) {
    if (y > 1620) { finish(); reset(); await new Promise(r => setTimeout(r, 0)); }
    ctx.fillText(text, 90, y); y += 43;
  }
  async function paragraph(text: string) {
    for (const row of text.split("\n")) {
      let current = "";
      for (const char of row) {
        if (ctx.measureText(current + char).width > 1060) { await line(current); current = ""; }
        current += char;
      }
      await line(current);
    }
    y += 18;
  }
  reset();
  await document.fonts.ready;
  for (const thread of backup.threads) {
    await paragraph(thread.title);
    for (const message of backup.messages[thread.id] ?? []) {
      await paragraph((message.role === "assistant" ? "Pi" : "Abhiraj") + "\n" + message.parts.map(p => p.type === "text" ? p.text : p.type === "data-attachment" ? `[${p.data.name}]` : "").join("\n"));
    }
  }
  for (const memory of backup.memories) await paragraph(memory.name + "\n\n" + memory.text);
  await paragraph("Custom instructions\n" + backup.settings.instructions);
  finish(); pdf.save(`pi-memories-${backup.exportedAt.slice(0, 10)}.pdf`);
}

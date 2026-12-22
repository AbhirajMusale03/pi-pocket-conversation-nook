/** Copy and steps for Pi's live thinking and research indicator. Pure module. */

export type MindMedia = "audio" | "video" | null;

export const MIND_TITLE = "Pi's Mind & Research";
export const REFLECTION_PILL_LABEL = "View Pi's reflection";

/** Step-by-step live progress tailored to what Pi is doing for this message. */
export function mindStages(opts: { searchOn: boolean; media?: MindMedia }): string[] {
  const stages = ["✨ Listening closely to your heart..."];
  if (opts.searchOn) {
    stages.push("🌐 Searching Google & gathering real-world facts...");
  } else if (opts.media === "video") {
    stages.push("🎬 Watching your video & gathering the pieces...");
  } else if (opts.media === "audio") {
    stages.push("🎧 Listening to your audio & gathering the pieces...");
  } else {
    stages.push("📖 Gathering your memories & the right pieces...");
  }
  stages.push("📖 Reading & connecting the pieces...");
  stages.push("🧠 Reflecting deeply to craft a warm answer...");
  return stages;
}

/** The reflection trail kept behind the optional "View Pi's reflection" pill. */
export function reflectionSteps(hasResearch: boolean): string[] {
  if (hasResearch) {
    return [
      "✨ Listened closely to your heart...",
      "🌐 Searched Google & gathered real-world facts...",
      "📖 Read & connected the pieces...",
      "🧠 Reflected to craft a warm answer...",
    ];
  }
  return [
    "✨ Listened closely to your heart...",
    "📖 Gathered your memories & connected the pieces...",
    "🧠 Reflected to craft a warm answer...",
  ];
}

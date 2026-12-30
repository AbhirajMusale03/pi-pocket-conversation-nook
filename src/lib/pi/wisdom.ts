/** One daily uplifting verse or thought shown on the welcome greeting card. */
export type CosmicWisdom = {
  id: string;
  /** Saint, teacher or principle the words come from. */
  source: string;
  /** Optional original Marathi abhanga couplet. */
  marathi?: string;
  /** Simple English meaning or quote shown under the Marathi verse. */
  meaning: string;
  emoji: string;
};

/**
 * Rotating daily blessings: authentic Tukaram and Namdev abhanga couplets with
 * English meaning, plus Buddha, Dr. Ambedkar and Universal Karma wisdom.
 */
export const DAILY_WISDOM: CosmicWisdom[] = [
  {
    id: "tukaram-sukhi",
    source: "Sant Tukaram Maharaj",
    marathi: "जगी सर्व सुखी असा कोण आहे । विचारें मना तुकोबा राहे ॥",
    meaning:
      "“Who in this world is truly happy? Ask your own mind,” says Tukaram. Real peace begins inside your own heart.",
    emoji: "🪷",
  },
  {
    id: "tukaram-vruksha",
    source: "Sant Tukaram Maharaj",
    marathi: "वृक्षवल्ली आम्हां सोयरीं वनचरें । पक्षी ही सुस्वरें आळविती ॥",
    meaning:
      "The trees, the plants and every forest creature are our kin; even the birds sing to us in sweet voices.",
    emoji: "🌳",
  },
  {
    id: "namdev-maruti",
    source: "Sant Namdev Maharaj",
    marathi: "माझा मारुती चित्तामंत । सुखरूप आणि सर्वांत ॥",
    meaning:
      "The Maruti within my heart is peaceful and supreme. Inner strength grows quietly when your heart rests in love.",
    emoji: "✨",
  },
  {
    id: "buddha-peace",
    source: "Gautama Buddha",
    meaning:
      "“Peace comes from within. Do not seek it without.” Calm is not far away; it is already waiting in your own breath.",
    emoji: "🕊️",
  },
  {
    id: "ambedkar-mind",
    source: "Dr. B. R. Ambedkar",
    meaning:
      "“Cultivation of mind should be the ultimate aim of human existence.” Keep learning, keep growing, and keep your dignity bright.",
    emoji: "👑",
  },
  {
    id: "karma-light",
    source: "Universal Principles of Karma",
    meaning:
      "Every action taken with a pure heart returns to you as light. Sow kindness today, and the Universe answers with grace.",
    emoji: "💫",
  },
  {
    id: "ambedkar-educate",
    source: "Dr. B. R. Ambedkar",
    meaning:
      "“Be educated, be organised, be agitated.” Knowledge, unity and brave honest effort lift a whole life.",
    emoji: "🌸",
  },
];

/** Whole days since the epoch in local time, so the blessing changes at midnight. */
export function wisdomDayNumber(now: Date = new Date()): number {
  return Math.floor(
    new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 86_400_000,
  );
}

/** The blessing for today. It rotates every day through the whole list. */
export function dailyWisdom(now: Date = new Date()): CosmicWisdom {
  const day = wisdomDayNumber(now);
  const index = ((day % DAILY_WISDOM.length) + DAILY_WISDOM.length) % DAILY_WISDOM.length;
  return DAILY_WISDOM[index] as CosmicWisdom;
}

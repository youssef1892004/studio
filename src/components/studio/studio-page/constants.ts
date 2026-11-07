/** Voices that belong to the "pro" tier of the ghaymah provider. */
export const PRO_VOICES_IDS = ["0", "1", "2", "3"];

/** Voices temporarily disabled because their provider is under maintenance. */
export const MAINTENANCE_VOICES = ["0", "1", "2", "3"];

/** Centered, unscaled, unrotated transform (percent-based x/y). */
export const DEFAULT_TRANSFORM = { scale: 1, x: 50, y: 50, rotation: 0 };

/** Tabs of the "Add" tool in the left panel. */
export const ADD_SUB_TOOLS = [
  { id: "voice", label: "صوت AI" },
  { id: "text", label: "نص" },
  { id: "image", label: "صورة" },
  { id: "motion", label: "موشن جرافيك" },
];

/** Tabs of the "Library" tool in the left panel. */
export const LIBRARY_SUB_TOOLS = [
  { id: "uploads", label: "الرفوعات" },
  { id: "assets", label: "المكتبة" },
  { id: "templates", label: "قوالب" },
  { id: "transcript", label: "Transcript" },
];

import { DEFAULT_TRANSFORM } from "../constants";

/** Normalizes a transform (fixes legacy 0,0 -> 50,50) and fills in defaults. */
export const normalizeTransform = (t?: any) => {
  if (!t) {
    return { ...DEFAULT_TRANSFORM };
  }
  return {
    ...t,
    scale: typeof t.scale === "number" && !isNaN(t.scale) ? t.scale : 1,
    rotation: typeof t.rotation === "number" && !isNaN(t.rotation) ? t.rotation : 0,
    x: typeof t.x === "number" && !isNaN(t.x) ? t.x : 50,
    y: typeof t.y === "number" && !isNaN(t.y) ? t.y : 50,
  };
};

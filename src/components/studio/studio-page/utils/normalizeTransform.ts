import { DEFAULT_TRANSFORM } from "../constants";

/** Normalizes a transform (fixes legacy 0,0 -> 50,50) and fills in defaults. */
export const normalizeTransform = (t?: any) => {
  if (!t) {
    return DEFAULT_TRANSFORM;
  }
  return {
    scale: t.scale ?? 1,
    rotation: t.rotation ?? 0,
    x: t.x == null ? 50 : t.x,
    y: t.y == null ? 50 : t.y,
    ...(t.width ? { width: t.width } : {}),
    ...(t.height ? { height: t.height } : {}),
  };
};

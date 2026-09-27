export function num(s: string | number, fallback = 0): number {
    const v = Number(s);
    return Number.isFinite(v) ? v : fallback;
}

/**
 * Helper to generate distinct image data URIs for asset stress testing
 */

export function generateTestImageDataUri(id: number, label: string, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
    <rect width="300" height="200" fill="${color}" rx="15"/>
    <circle cx="150" cy="80" r="40" fill="rgba(255,255,255,0.2)"/>
    <text x="150" y="85" font-family="sans-serif" font-size="28" font-weight="bold" fill="#ffffff" text-anchor="middle">#${id}</text>
    <text x="150" y="150" font-family="sans-serif" font-size="18" fill="#ffffff" text-anchor="middle">${label}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}


import { NextRequest, NextResponse } from 'next/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const resolvedParams = await params;
  const filename = resolvedParams.filename || 'asset.svg';
  const assetId = filename.replace(/\.svg$/i, '');

  // Generate responsive SVG graphic asset matching the asset ID category
  let primaryColor = '#8B5CF6'; // Default purple
  let iconContent = '<circle cx="100" cy="100" r="40" fill="url(#grad)" />';

  const lower = assetId.toLowerCase();

  if (lower.includes('mic') || lower.includes('audio') || lower.includes('podcast')) {
    primaryColor = '#EC4899'; // Pink
    iconContent = `
      <rect x="80" y="50" width="40" height="70" rx="20" fill="url(#grad)" />
      <path d="M60 100 C60 140, 140 140, 140 100" fill="none" stroke="url(#grad)" stroke-width="8" stroke-linecap="round" />
      <line x1="100" y1="135" x2="100" y2="165" stroke="url(#grad)" stroke-width="8" stroke-linecap="round" />
    `;
  } else if (lower.includes('trophy') || lower.includes('gold') || lower.includes('award')) {
    primaryColor = '#F59E0B'; // Gold/Amber
    iconContent = `
      <path d="M60 50 L140 50 L130 110 C120 135, 80 135, 70 110 Z" fill="url(#grad)" />
      <path d="M100 130 L100 160 M75 160 L125 160" stroke="url(#grad)" stroke-width="8" stroke-linecap="round" />
    `;
  } else if (lower.includes('chart') || lower.includes('dollar') || lower.includes('finance')) {
    primaryColor = '#10B981'; // Emerald
    iconContent = `
      <rect x="50" y="110" width="20" height="50" rx="4" fill="url(#grad)" />
      <rect x="90" y="70" width="20" height="90" rx="4" fill="url(#grad)" />
      <rect x="130" y="40" width="20" height="120" rx="4" fill="url(#grad)" />
    `;
  } else if (lower.includes('game') || lower.includes('gaming')) {
    primaryColor = '#3B82F6'; // Blue
    iconContent = `
      <rect x="40" y="70" width="120" height="65" rx="25" fill="url(#grad)" />
      <circle cx="70" cy="102" r="8" fill="#FFFFFF" />
      <circle cx="130" cy="95" r="5" fill="#FFFFFF" />
      <circle cx="142" cy="107" r="5" fill="#FFFFFF" />
    `;
  }

  const svgContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="200" height="200" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${primaryColor}" />
      <stop offset="100%" stop-color="#6366F1" />
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.3"/>
    </filter>
  </defs>
  <rect width="200" height="200" rx="32" fill="#0F172A" />
  <rect x="8" y="8" width="184" height="184" rx="24" fill="none" stroke="${primaryColor}" stroke-width="2" stroke-dasharray="6 6" opacity="0.4" />
  <g filter="url(#shadow)">
    ${iconContent}
  </g>
</svg>`;

  return new NextResponse(svgContent, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=3600, immutable'
    }
  });
}

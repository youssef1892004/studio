// File path: next.config.js
/** @type {import('next').NextConfig} */
const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const ffmpegStaticPath = require('ffmpeg-static');

const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  // Ensure client chunks resolve from the correct origin/port in dev
  // Use NEXT_PUBLIC_BASE_URL to avoid hardcoded localhost:3000 when dev server chooses another port
  assetPrefix: process.env.NEXT_PUBLIC_BASE_URL || '',
  eslint: {
    // Ignore ESLint during production build to avoid blocking on config mismatches
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'csspicker.dev' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: '*.wasabisys.com' },
      { protocol: 'https', hostname: '*.amazonaws.com' },
    ],
  },
  async headers() {
    return [
      // Global Security Headers - The bedrock of isolation for SharedArrayBuffer
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          // COOP and COEP are REQUIRED for ffmpeg.wasm and Whisper (SharedArrayBuffer)
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
          // CORP allows cross-origin loading of our assets if needed
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        ],
      },
      // FFmpeg static assets - must allow cross-origin resource sharing
      {
        source: '/ffmpeg/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable, no-transform' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
        ],
      },
      // App WebAssembly files
      {
        source: '/wasm/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable, no-transform' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
        ],
      },
      // Whisper/Worker specific overrides
      {
        source: '/:file(whisper.*|transcriber.worker.js|coi-serviceworker.js)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
        ],
      },
      // Studio route - Specific CSP for the editor
      {
        source: '/studio/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:",
              "worker-src 'self' blob:",
              "media-src 'self' blob: data: https://*.wasabisys.com https://*.amazonaws.com",
              "connect-src 'self' blob: https://*.wasabisys.com https://*.amazonaws.com wss: ws: https://*.hasura.io https://*.ghaymah.systems https://cloud.umami.is https://us.i.posthog.com",
              "img-src 'self' blob: data: https://*.wasabisys.com https://*.amazonaws.com https://images.unsplash.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
              "frame-src 'none'",
              "object-src 'none'",
            ].join('; '),
          },
        ],
      },
      // API routes serving assets
      {
        source: '/api/asset-proxy',
        headers: [
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ],
      },
    ]
  },
  webpack: (config, { isServer }) => {
    // We only need ffmpeg for merging on the server
    if (isServer) {


      config.plugins.push(
        new CopyPlugin({
          patterns: [
            {
              from: ffmpegStaticPath,
              to: path.join(__dirname, '.next/server/vendor-chunks/'),
            },
          ],
        })
      );
    }
    return config;
  },
};

module.exports = nextConfig;
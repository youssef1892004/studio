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
      // Global Security Headers
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
      // FFmpeg static assets (worker/wasm/js)
      {
        source: '/ffmpeg/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable, no-transform' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
      // App WebAssembly files (like media_engine_bg.wasm)
      {
        source: '/wasm/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable, no-transform' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
        ],
      },
      // Whisper WebAssembly + worker files (require SharedArrayBuffer → COOP/COEP)
      {
        source: '/:file(whisper.*|coi-serviceworker.js)',
        headers: [
          { key: 'Content-Type', value: 'application/wasm' },
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
      // Studio route (COOP/COEP + CSP)
      {
        source: '/studio/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
          value: [
              // Allow loading scripts from same origin, inline scripts, eval (for FFmpeg/wasm), and blob workers
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:",
              // Allow web workers from same origin and blob:
              "worker-src 'self' blob:",
              // Allow media from S3/Wasabi
              "media-src 'self' blob: data: https://voicestudio.s3.eu-south-1.wasabisys.com https://*.wasabisys.com https://*.amazonaws.com",
              // Allow fetch/XHR to same origin and external services
              "connect-src 'self' blob: https://*.wasabisys.com https://*.amazonaws.com wss: ws: https://*.hasura.io https://*.ghaymah.systems https://cloud.umami.is https://us.i.posthog.com",
              // Allow styles inline (needed by many libraries)
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              // Allow Google Fonts
              "font-src 'self' https://fonts.gstatic.com data:",
            ].join('; '),
          },
          {
            key: "Cross-Origin-Embedder-Policy",
            value: "require-corp",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin",
          },
        ],
      },
      // API routes serving assets
      {
        source: '/api/asset-proxy',
        headers: [
          {
            key: "Cross-Origin-Resource-Policy",
            value: "cross-origin",
          },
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
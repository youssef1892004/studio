// File path: next.config.js
/** @type {import('next').NextConfig} */
const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const ffmpegStaticPath = require('ffmpeg-static');

const distDir = process.env.NEXT_DIST_DIR || '.next';

const nextConfig = {
  distDir,
  output: 'standalone',
  serverExternalPackages: ['sharp', 'ffmpeg-static'],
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
      { protocol: 'https', hostname: 'yt3.ggpht.com' },
      { protocol: 'https', hostname: '*.googleusercontent.com' },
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
      // Studio route (COOP/COEP + CSP) — covers bare /studio and all locale prefixes
      // i18n router rewrites /ar/studio/:path* and /en/studio/:path* to the same page,
      // so both source patterns MUST carry identical COOP/COEP headers or VideoEncoder
      // and SharedArrayBuffer will be blocked by the browser security model.
      ...[
        '/studio/:path*',
        '/:locale(ar|en)/studio/:path*',
        '/projects/:id/create',
        '/:locale(ar|en)/projects/:id/create',
      ].map((source) => ({
        source,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' blob: https://analytics.muejam.com",
              "worker-src 'self' blob:",
              "media-src 'self' blob: data: https://voicestudio.s3.eu-south-1.wasabisys.com https://*.wasabisys.com https://*.amazonaws.com https://sfxmint.com https://*.sfxmint.com",
              "connect-src 'self' blob: https://graphql.muejam.com https://*.muejam.com https://*.wasabisys.com https://*.amazonaws.com https://www.googleapis.com https://youtube.googleapis.com wss: ws: https://*.hasura.io https://*.ghaymah.systems https://cloud.umami.is https://sfxmint.com https://*.sfxmint.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
            ].join('; '),
          },
          {
            key: 'Cross-Origin-Embedder-Policy',
            value: 'require-corp',
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
        ],
      })),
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
              to: path.join(__dirname, distDir, 'server/bin/'),
            },
          ],
        })
      );
    } else {
      // Fix Case C: Webpack client builds attempting to open nonexistent 'node_modules/buffer/index.js'
      // Point directly to Next.js's valid, existing, precompiled buffer module
      config.resolve = config.resolve || {};
      config.resolve.alias = {
        ...config.resolve.alias,
        buffer: path.resolve(__dirname, 'node_modules/next/dist/compiled/buffer'),
      };
      config.resolve.fallback = {
        ...config.resolve.fallback,
        buffer: path.resolve(__dirname, 'node_modules/next/dist/compiled/buffer'),
      };
    }
    return config;
  },
};

module.exports = nextConfig;
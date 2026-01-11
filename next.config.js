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
  async headers() {
    return [
      // Apply COOP/COEP only to /studio routes (FFmpeg export)
      {
        source: '/studio/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "media-src 'self' blob: https://voicestudio.s3.eu-south-1.wasabisys.com https://*.wasabisys.com https://*.amazonaws.com;",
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
      // Headers for FFmpeg static files (Worker/WASM)
      {
        source: '/ffmpeg/:path*',
        headers: [
          {
            key: "Cross-Origin-Resource-Policy",
            value: "cross-origin",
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
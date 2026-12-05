import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";
import securityHeaders from "./server/security-headers.json";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

// The headers live in server/security-headers.json because the server that
// hands out pre-compressed files (server/precompressed.cjs) sends them too.
// Next.js renders inline bootstrap scripts, and pages here are prerendered, so
// they cannot carry a per-request nonce: 'unsafe-inline' is required.
// 'wasm-unsafe-eval' covers the offline SQLite and sync engines.
// img-src allows remote pictures for the image-from-URL preview.
const headers = securityHeaders.map(({ key, value }) =>
  key === "Content-Security-Policy" && process.env.NODE_ENV === "development"
    ? { key, value: value.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'") }
    : { key, value }
);

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // No <Image> components anywhere in this app — all resizing/WebP encoding is
  // done by the Go backend on upload. Disabling the built-in optimizer stops
  // Next from tracing `sharp` + libvips (~26 MB) into the standalone bundle.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        // Serve .wasm files with the correct MIME type (required for streaming instantiation)
        source: "/:path*.wasm",
        headers: [{ key: "Content-Type", value: "application/wasm" }],
      },
      {
        // Previously set by Caddy, which has been removed from the container.
        // TLS itself is terminated upstream (Nginx Proxy Manager).
        source: "/:path*",
        headers,
      },
    ];
  },
};

export default withBundleAnalyzer(nextConfig);

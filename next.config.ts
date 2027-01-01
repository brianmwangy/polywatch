import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

// The browser only talks to this origin: every upstream call is proxied by an
// API route and Space Mono is self-hosted by next/font. The one third-party
// asset is Polymarket's event images (img-src https:). Inline scripts stay
// allowed because Next's App Router hydration and the theme-init script in
// layout.tsx are inline. Dev adds eval and the HMR websocket.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Emit a self-contained server bundle for a slim Docker runtime image
  output: "standalone",
  // The hosted copy reads published analyst runs, the shown-forecast log and the published X feed from disk: ship them with the routes that read them.
  outputFileTracingIncludes: {
    "/api/insights": ["./published/insights/**/*", "./published/xai/**/*"],
    "/api/track": ["./published/insights/**/*", "./published/forecasts/**/*"],
    "/api/alerts": ["./published/insights/**/*", "./published/x/**/*", "./published/xai/**/*"],
    "/api/news": ["./published/x/**/*", "./published/xai/**/*"],
    "/api/paper": ["./published/paper/**/*"],
    "/api/advisor": ["./published/insights/**/*", "./published/xai/**/*"],
    "/api/revisions": ["./published/insights/**/*"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Disable Next.js fetch cache globally — we handle our own polling intervals
  experimental: {
    // Next 16.4+ stops `next build` when an AI agent runs it on a version with a known advisory; opted out 2026-11-17 (npm audit + Dependabot already report advisories).
    agentUpgrade: false,
    serverComponentsHmrCache: false,
  },
};

export default nextConfig;

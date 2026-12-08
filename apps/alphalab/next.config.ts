import type { NextConfig } from "next";

// Served at lab.tomwm.co.uk/alphalab through a rewrite in the root
// vercel.json, so the prefix applies only to Vercel builds; locally the app
// runs at /. Same pattern as apps/revisionlab.
const basePath = process.env.VERCEL ? "/alphalab" : "";

const nextConfig: NextConfig = {
  // The Dock app runs its own production build here, apart from `npm run dev`.
  distDir: process.env.ALPHALAB_DIST || ".next",
  ...(basePath ? { basePath } : {}),
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  serverExternalPackages: ["@libsql/client", "libsql"],
};

export default nextConfig;

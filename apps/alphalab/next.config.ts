import type { NextConfig } from "next";

// Served at lab.tomwm.co.uk/alphalab through a rewrite in the root
// vercel.json, so the prefix applies only to Vercel builds; locally the app
// runs at /. Same pattern as apps/revisionlab.
const basePath = process.env.VERCEL ? "/alphalab" : "";

const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  serverExternalPackages: ["@libsql/client", "libsql"],
};

export default nextConfig;

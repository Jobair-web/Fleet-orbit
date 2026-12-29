import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Leaflet ships ESM that is fine, but keep it transpiled for safety.
  transpilePackages: ["leaflet"],
};

export default nextConfig;

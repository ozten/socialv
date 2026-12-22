import type { NextConfig } from "next";

const config: NextConfig = {
  // The repository root has its own lockfile; this app stands alone.
  turbopack: { root: import.meta.dirname },
};

export default config;

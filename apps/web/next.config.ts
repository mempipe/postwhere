import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

const webUrl = process.env.WEB_URL;

const config: NextConfig = {
  // `next dev` would otherwise write an AGENTS.md here, beside the root's.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // `next dev` refuses its own requests from any host but localhost, such as a
  // tunnel's.
  allowedDevOrigins: webUrl ? [new URL(webUrl).hostname] : [],
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
};

export default config;

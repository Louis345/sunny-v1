/**
 * SANDBOX ONLY: the wardrobe revamp closet demo on its own dev server (port 5179), so the kiosk's config and
 * build are untouched. Open http://localhost:5179/closet-sandbox.html. Never built, never deployed.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";
import { closetSandboxTalk } from "./closetSandboxTalk";

const webDir = path.dirname(fileURLToPath(import.meta.url));

export default mergeConfig(base, defineConfig({
  plugins: [closetSandboxTalk(webDir)],
  server: { port: 5179, strictPort: true },
}));

/**
 * SANDBOX ONLY: the wardrobe revamp closet demo on its own dev server (port 5179), so the kiosk's config and
 * build are untouched. Open http://localhost:5179/closet-sandbox.html. Never built, never deployed.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "./vite.config";
import { closetSandboxTalk } from "./closetSandboxTalk";

const webDir = path.dirname(fileURLToPath(import.meta.url));

/** The root URL is the kiosk app, which needs its backend; on this server it sends you to the closet instead. */
const rootToCloset: Plugin = {
  name: "closet-sandbox-root-redirect",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url === "/" || req.url === "/index.html") {
        res.statusCode = 302;
        res.setHeader("Location", "/closet-sandbox.html");
        res.end();
        return;
      }
      next();
    });
  },
};

export default mergeConfig(base, defineConfig({
  plugins: [rootToCloset, closetSandboxTalk(webDir)],
  server: { port: 5179, strictPort: true },
}));

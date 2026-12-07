/**
 * SANDBOX ONLY: the wardrobe revamp closet demo on its own dev server (port 5179), so the kiosk's config and
 * build are untouched. Open http://localhost:5179/closet-sandbox.html. Never built, never deployed.
 * Her talk goes through /api (proxied to the local Sunny server on :3001, see launch.json "sunny-api-sandbox").
 */
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "./vite.config";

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
  plugins: [rootToCloset],
  server: { port: 5179, strictPort: true },
}));

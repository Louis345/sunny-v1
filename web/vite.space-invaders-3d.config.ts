import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Builds the big Space Invaders (web/src/games/spaceInvaders3d.ts -> dist/games/space-invaders-3d/game.js), one file with its own three.js,
// opened by web/public/games/space-invaders-3d.html in the game player.
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: path.resolve(__dirname, "dist/games/space-invaders-3d"),
    emptyOutDir: false,
    copyPublicDir: false,
    target: "es2022",
    lib: { entry: path.resolve(__dirname, "src/games/spaceInvaders3d.ts"), formats: ["es"], fileName: () => "game.js" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

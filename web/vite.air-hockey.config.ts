import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Builds air hockey (web/src/games/airHockey.ts -> dist/games/air-hockey/game.js), one file with its own three.js,
// opened by web/public/games/air-hockey.html in the game player.
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: path.resolve(__dirname, "dist/games/air-hockey"),
    emptyOutDir: false,
    copyPublicDir: false,
    target: "es2022",
    lib: { entry: path.resolve(__dirname, "src/games/airHockey.ts"), formats: ["es"], fileName: () => "game.js" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Builds the pet farm (web/src/games/petFarm.ts -> dist/games/pet-farm/game.js), one file with its own three.js,
// opened by web/public/games/pet-farm.html inside PetFarmOverlay.
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: path.resolve(__dirname, "dist/games/pet-farm"),
    emptyOutDir: false,
    copyPublicDir: false,
    target: "es2022",
    lib: { entry: path.resolve(__dirname, "src/games/petFarm.ts"), formats: ["es"], fileName: () => "game.js" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Builds one of the two festival prize games into dist/games/<id>/game.js, one file with its own three.js, opened by
// web/public/games/<id>.html in the game player. MATSURI_GAME says which.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTRIES: Record<string, string> = { "ninja-neko": "src/games/ninjaNeko.ts", "kingyo-sukui": "src/games/kingyoSukui.ts" };
const game = process.env.MATSURI_GAME ?? "", entry = ENTRIES[game];
if (!entry) throw new Error(`MATSURI_GAME must be one of ${Object.keys(ENTRIES).join(", ")}, not "${game}"`);

export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: path.resolve(__dirname, "dist/games", game),
    emptyOutDir: false,
    copyPublicDir: false,
    target: "es2022",
    lib: { entry: path.resolve(__dirname, entry), formats: ["es"], fileName: () => "game.js" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});

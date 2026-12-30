// Packs the 3D Space Invaders demo into one page that opens with a double-click:
// node web/scripts/buildSpaceInvaders3dDemo.mjs <out.html>
// The game, its world, both companions and their movements are inside the page; it needs no server and no internet.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), out = process.argv[2];
if (!out) throw new Error("say where to write the page");
const made = await build({ root: web, configFile: false, logLevel: "warn", define: { "process.env.NODE_ENV": JSON.stringify("production") }, build: { write: false, target: "es2022", copyPublicDir: false, lib: { entry: path.join(web, "src/games/spaceInvaders3d.ts"), formats: ["es"], fileName: () => "game.js" }, rollupOptions: { output: { inlineDynamicImports: true } } } });
const game = [made].flat()[0].output.find((o) => o.type === "chunk").code.replaceAll("</script", "<\\/script");
const names = ["/games/space-invaders-3d/world.glb", "/games/space-invaders-3d/cast.glb", "/companions/673852811403133503.vrm", "/companions/princess.vrm", ...["idle_stand", "wave", "surprise_jump", "silly_laugh", "silly_dancing", "salsa_dancing"].map((n) => `/animations/${n}.fbx`)];
const files = Object.fromEntries(names.map((file) => [file, gzipSync(readFileSync(path.join(web, "public", file)), { level: 9 }).toString("base64")]));
const inside = `<script>{ const files = ${JSON.stringify(files)}, web = window.fetch.bind(window);
// A page opened from a folder has no address of its own, so a path like /companions/x cannot be asked for: give it one.
window.Request = class extends window.Request { constructor(what, how) { super(typeof what === "string" && what.startsWith("/") ? "https://demo.invalid" + what : what, how); } };
window.fetch = (what, how) => { const url = String(what?.url ?? what), name = Object.keys(files).find((f) => url.endsWith(f)); if (!name) return web(what, how); const bytes = Uint8Array.from(atob(files[name]), (c) => c.charCodeAt(0)); return Promise.resolve(new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")))); }; }</script>`;
const page = readFileSync(path.join(web, "space-invaders-3d.html"), "utf8"), tag = '<script type="module" src="/src/games/spaceInvaders3d.ts"></script>';
if (!page.includes(tag)) throw new Error("the page no longer loads the game the way this script expects");
writeFileSync(out, page.replace(tag, () => `${inside}\n<script type="module">${game}</script>`));
console.log(` 🎮 [space-invaders-3d] [demo page] [written] ${out} ${(readFileSync(out).length / 1e6).toFixed(1)} MB`);

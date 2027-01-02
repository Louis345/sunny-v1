// Cuts each pet out of her farm's one big 3D file into its own small one (about 0.4 MB instead of 9.7), for the pet on
// top of her pages. Run again when the farm's pets change: node web/scripts/splitPets.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = new URL("../public/games/pet-farm/", import.meta.url), file = readFileSync(new URL("farm.glb", dir));
const jsonBytes = file.readUInt32LE(12), farm = JSON.parse(file.toString("utf8", 20, 20 + jsonBytes)), bin = file.subarray(20 + jsonBytes + 8);
mkdirSync(new URL("pets/", dir), { recursive: true });
for (const root of farm.nodes.filter((node) => node.name?.startsWith("pet_"))) {
  const out = { asset: farm.asset, scene: 0, scenes: [{ nodes: [0] }], nodes: [], meshes: [], materials: farm.materials, accessors: [], bufferViews: [], buffers: [] }, parts = [], moved = new Map();
  let size = 0;
  const accessor = (index) => {
    if (moved.has(index)) return moved.get(index);
    const from = farm.accessors[index], view = farm.bufferViews[from.bufferView], start = view.byteOffset ?? 0, pad = (4 - (view.byteLength % 4)) % 4;
    out.bufferViews.push({ ...view, buffer: 0, byteOffset: size }); parts.push(bin.subarray(start, start + view.byteLength), Buffer.alloc(pad)); size += view.byteLength + pad;
    out.accessors.push({ ...from, bufferView: out.bufferViews.length - 1 }); moved.set(index, out.accessors.length - 1); return out.accessors.length - 1;
  };
  const add = (node) => {
    const at = out.nodes.push({ ...node }) - 1, copy = out.nodes[at];
    if (node.mesh !== undefined) { const mesh = farm.meshes[node.mesh]; copy.mesh = out.meshes.push({ ...mesh, primitives: mesh.primitives.map((part) => ({ ...part, attributes: Object.fromEntries(Object.entries(part.attributes).map(([name, index]) => [name, accessor(index)])), ...(part.indices === undefined ? {} : { indices: accessor(part.indices) }) })) }) - 1; }
    if (node.children) copy.children = node.children.map((child) => add(farm.nodes[child]));
    return at;
  };
  add(root); out.buffers = [{ byteLength: size }];
  const text = Buffer.from(JSON.stringify(out)), json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]), head = Buffer.alloc(20), tail = Buffer.alloc(8);
  head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + size, 8); head.writeUInt32LE(json.length, 12); head.write("JSON", 16); tail.writeUInt32LE(size, 0); tail.write("BIN\0", 4);
  writeFileSync(new URL(`pets/${root.name.slice(4)}.glb`, dir), Buffer.concat([head, json, tail, ...parts]));
  console.log(` 🎮 [pet-files] [cut] ${root.name.slice(4)} ${Math.round(size / 1024)} KB`);
}

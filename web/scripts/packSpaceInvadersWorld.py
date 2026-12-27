"""Makes the small world of the 3D Space Invaders from the pet farm's Blender export, about a third of the size.
python3 web/scripts/packSpaceInvadersWorld.py <farm.glb> web/public/games/space-invaders-3d/world.glb
Keeps the island and three pets, leaves out the shop, the other pets and their growing-up parts; positions stay exact,
normals and colours are stored in bytes. The farm itself is built by build.py in the pet farm demo (Blender)."""
import json, re, struct, sys
import numpy as np

raw = open(sys.argv[1], "rb").read(); size = struct.unpack("<I", raw[12:16])[0]; src = json.loads(raw[20:20 + size]); data = raw[28 + size:]
TYPES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}; WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
def read(i):
    a = src["accessors"][i]; v = src["bufferViews"][a["bufferView"]]; w = WIDTH[a["type"]]; t = np.dtype(TYPES[a["componentType"]])
    assert v.get("byteStride", w * t.itemsize) == w * t.itemsize
    return np.frombuffer(data, t, a["count"] * w, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, w)
KEEP = re.compile(r"^(terrain|rock|props|glow|canopy|sail|cloud\d|islet\d|(pet_)?(frostkit|dewbun|emberleaf)(?!_s[23]_).*)$")
out = {"asset": {"version": "2.0"}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"], "materials": src["materials"], "nodes": [], "meshes": [], "accessors": [], "bufferViews": []}
blob = bytearray(); new = {}
def write(a, kind, comp, target, norm=False, box=False):
    while len(blob) % 4: blob.append(0)
    view = {"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target}
    if target == 34962: view["byteStride"] = a.shape[1] * a.itemsize
    blob.extend(a.tobytes()); out["bufferViews"].append(view)
    acc = {"bufferView": len(out["bufferViews"]) - 1, "componentType": comp, "count": len(a), "type": kind}
    if norm: acc["normalized"] = True
    if box: acc["min"], acc["max"] = [float(x) for x in a.min(0)], [float(x) for x in a.max(0)]
    out["accessors"].append(acc); return len(out["accessors"]) - 1
def pad4(a, fill, t): return np.concatenate([a, np.full((len(a), 1), fill, t)], 1)
for i, n in enumerate(src["nodes"]):
    if not KEEP.match(n["name"]): continue
    node = {k: v for k, v in n.items() if k not in ("mesh", "children")}
    if "mesh" in n:
        prims = []
        for p in src["meshes"][n["mesh"]]["primitives"]:
            at = p["attributes"]; index = read(p["indices"]); count = src["accessors"][at["POSITION"]]["count"]; attrs = {"POSITION": write(read(at["POSITION"]), "VEC3", 5126, 34962, box=True)}
            attrs["NORMAL"] = write(pad4(np.round(read(at["NORMAL"]) * 127).astype("i1"), 0, "i1"), "VEC3", 5120, 34962, True)
            attrs["COLOR_0"] = write((read(at["COLOR_0"]) >> 8).astype("u1"), "VEC4", 5121, 34962, True)
            small = count < 65536; prims.append({"attributes": attrs, "indices": write(index.astype("<u2" if small else "<u4"), "SCALAR", 5123 if small else 5125, 34963), "material": p["material"]})
        out["meshes"].append({"name": n["name"], "primitives": prims}); node["mesh"] = len(out["meshes"]) - 1
    new[i] = len(out["nodes"]); out["nodes"].append(node)
for i, j in new.items():
    kids = [new[c] for c in src["nodes"][i].get("children", []) if c in new]
    if kids: out["nodes"][j]["children"] = kids
inside = {c for n in out["nodes"] for c in n.get("children", [])}
out["scenes"] = [{"nodes": [i for i in range(len(out["nodes"])) if i not in inside]}]; out["scene"] = 0; out["buffers"] = [{"byteLength": len(blob)}]
text = json.dumps(out, separators=(",", ":")).encode(); text += b" " * (-len(text) % 4); blob += b"\0" * (-len(blob) % 4)
open(sys.argv[2], "wb").write(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(blob)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
print(f" 🎮 [space-invaders-3d] [world] [packed] nodes={len(out['nodes'])} bytes={28 + len(text) + len(blob)}")

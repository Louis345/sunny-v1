/**
 * SANDBOX ONLY. Her real 3D body in the closet: the kiosk's own VRM loader, wardrobe dresser (dressCompanionVrm,
 * the same call the board portrait and FaceTime use) and CompanionMotor (idle, camera fit, one-shot animations).
 * A look change loads a fresh model and swaps it in when dressed, so the old look stays on screen meanwhile.
 */
import * as THREE from "three";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { CompanionMotor } from "../companion/CompanionMotor";
import type { CompanionManifestEntry } from "../companion/companions.generated";
import { captureXwearAvatarBindPose, dressCompanionVrm } from "../lib/dressCompanion";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";
import type { WardrobeSelection } from "../lib/wardrobeStore";
import { loadCompanionVrm } from "../utils/loadCompanionVrm";
import { resolveVrmExpressionName } from "../utils/vrmRequirements";
import type { VrmFace } from "./sandboxEmotes";

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [closet-sandbox] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

type FaceOverride = { face: VrmFace; weight: number; startedAt: number; durationMs: number };

export class ClosetStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
  private readonly motor = new CompanionMotor();
  private readonly clock = new THREE.Clock();
  private vrm: VRM | null = null;
  private entry: CompanionManifestEntry | null = null;
  private loadToken = 0;
  private frame = 0;
  private disposed = false;
  private face: FaceOverride | null = null;
  speaking = false;
  analyser: AnalyserNode | null = null;

  private readonly mount: HTMLDivElement;

  constructor(mount: HTMLDivElement) {
    this.mount = mount;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = "block";
    mount.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const key = new THREE.DirectionalLight(0xffffff, 0.95);
    key.position.set(1.2, 2.2, 1.6);
    this.scene.add(key);
    this.motor.setCamera(this.camera);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      this.frame = requestAnimationFrame(loop);
      this.tick();
    };
    loop();
  }

  /** The model a look is drawn on: her dressable body when one is prepared, else her own model. */
  static modelUrlFor(entry: CompanionManifestEntry): string {
    return resolvePreparedWardrobePresentation(entry.id)?.bodyModelUrl ?? entry.vrmUrl;
  }

  private lastMove: { name: string; at: number } | null = null;
  private attachedAt = 0;

  async show(entry: CompanionManifestEntry, look: WardrobeSelection): Promise<"ready" | "fallback" | "stale"> {
    const token = ++this.loadToken;
    const started = performance.now();
    const isStale = () => this.disposed || token !== this.loadToken;
    let modelUrl = ClosetStage.modelUrlFor(entry);
    let result: "ready" | "fallback" = "ready";
    let vrm: VRM;
    try {
      vrm = await loadCompanionVrm(modelUrl, { webgpu: false });
    } catch (error: unknown) {
      // Her dressable body is missing on this Mac: she stands in her own model and cannot wear outfits.
      console.warn(` 🎮 [closet-sandbox] [body] [not-ready] companion=${entry.id} model=${modelUrl} → own model`, error);
      modelUrl = entry.vrmUrl;
      result = "fallback";
      vrm = await loadCompanionVrm(modelUrl, { webgpu: false });
    }
    if (isStale()) {
      VRMUtils.deepDispose(vrm.scene);
      return "stale";
    }
    captureXwearAvatarBindPose(vrm.scene);
    await dressCompanionVrm(vrm, look, modelUrl, isStale, "closet-sandbox");
    if (isStale()) {
      VRMUtils.deepDispose(vrm.scene);
      return "stale";
    }
    vrm.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) mesh.frustumCulled = false;
    });
    const previous = this.vrm;
    const rect = this.mount.getBoundingClientRect();
    this.motor.attachVrm(vrm, this.scene, rect.width, rect.height, entry.companionConfig);
    this.vrm = vrm;
    this.frameFullBody();
    // Attaching starts her idle loop, which would wipe a move asked for while this look was loading
    // (dressing her reloads the model). Replay that move on the new model.
    if (this.lastMove && this.lastMove.at > this.attachedAt && performance.now() - this.lastMove.at < 3000) {
      this.motor.playAnimation(this.lastMove.name, { loop: false });
      log("move", "replayed", `move=${this.lastMove.name} after_load_ms=${Math.round(performance.now() - this.lastMove.at)}`);
    }
    this.attachedAt = performance.now();
    this.entry = entry;
    if (previous) VRMUtils.deepDispose(previous.scene);
    log("look", "shown", `companion=${entry.id} outfit=${look.outfitId} tint=${look.outfitMaterialVariant?.tint ?? "-"} head=${look.accessoryId} model=${modelUrl} ms=${Math.round(performance.now() - started)}`);
    return result;
  }

  playAnimation(name: string): void {
    this.lastMove = { name, at: performance.now() };
    if (!this.vrm) return;
    this.motor.playAnimation(name, { loop: false });
  }

  setFace(face: VrmFace, weight: number, durationMs: number): void {
    this.face = face === "neutral" ? null : { face, weight, startedAt: performance.now(), durationMs };
  }

  /** A small picture of her current look for a saved-look card. */
  snapshot(): string {
    const source = this.renderer.domElement;
    const out = document.createElement("canvas");
    out.width = 300;
    out.height = 460;
    const ctx = out.getContext("2d");
    if (!ctx) return "";
    const scale = Math.min(out.width / source.width, out.height / source.height) * 1.08;
    const w = source.width * scale;
    const h = source.height * scale;
    ctx.drawImage(source, (out.width - w) / 2, out.height - h, w, h);
    return out.toDataURL("image/png");
  }

  resize(): void {
    const rect = this.mount.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.motor.syncCameraToMount(w, h);
    this.frameFullBody();
  }

  /** Head to toe filling the mount: the closet stands her full height on the left (mock step 2). */
  private frameFullBody(): void {
    const vrm = this.vrm;
    if (!vrm) return;
    vrm.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(vrm.scene);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const byHeight = (size.y * 1.08) / 2 / Math.tan(fov / 2);
    // Height only: at attach she is still in her T-pose, so her bounding box is as wide as her arm span.
    const distance = byHeight;
    this.camera.position.set(center.x, center.y, center.z + distance);
    this.camera.lookAt(center.x, center.y, center.z);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.motor.dispose();
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private tick(): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.motor.tick({
      dt,
      dtMs: dt * 1000,
      companionEvents: [],
      companion: this.entry?.companionConfig ?? null,
      childId: null,
      toggledOff: false,
      activeNodeScreen: null,
      analyser: this.analyser,
    });
    this.applyFaceOverride();
    this.renderer.render(this.scene, this.camera);
  }

  /** Her built-in face for the current emote, eased in and out, plus a mouth flap when her voice has no analyser. */
  private applyFaceOverride(): void {
    const em = this.vrm?.expressionManager;
    if (!em) return;
    let touched = false;
    const face = this.face;
    if (face) {
      const t = (performance.now() - face.startedAt) / face.durationMs;
      if (t >= 1) {
        this.face = null;
      } else {
        const envelope = Math.min(1, t * 6) * Math.min(1, (1 - t) * 4);
        const name = resolveVrmExpressionName(em, face.face);
        if (name) {
          em.setValue(name, face.weight * envelope);
          touched = true;
        }
      }
    }
    if (this.speaking && !this.analyser) {
      const mouth = resolveVrmExpressionName(em, "aa");
      if (mouth) {
        em.setValue(mouth, 0.25 + 0.35 * Math.abs(Math.sin(performance.now() / 90)));
        touched = true;
      }
    }
    if (touched) em.update();
  }
}

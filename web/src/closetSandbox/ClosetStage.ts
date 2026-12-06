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

/** A colourway for one of Sunny's three fitted accessory shapes. `main`: the crown's gold, the ears' fur, the
 * halo's glow. `accent`: the crown's jewel, the ears' inner part. */
export type AccessoryColours = { main: string; accent?: string };

/** The shared accessory code makes each shape in fixed colours; the main part is the one in these colours. */
const MAIN_PART_COLOURS = new Set([0xffc83d, 0x7c3aed, 0xfff1a8]);

/** SANDBOX ONLY: repaint a worn accessory in a colourway, keeping its fitted size and place. */
function recolourAccessory(root: THREE.Object3D, accessoryId: string, colours: AccessoryColours): void {
  let group: THREE.Object3D | undefined;
  root.traverse((object) => {
    if (object.name === `sunny-wardrobe-${accessoryId}`) group = object;
  });
  if (!group) {
    log("accessory", "recolour-missed", `accessory=${accessoryId} (not on her)`);
    return;
  }
  const painted = new Set<THREE.Material>();
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (painted.has(material) || !material.color) return;
    painted.add(material);
    const isMain = MAIN_PART_COLOURS.has(material.color.getHex());
    const hex = isMain ? colours.main : colours.accent;
    if (!hex) return;
    material.color.set(hex);
    // The halo glows: tint its glow too, a little darker so the colour still reads.
    if (material.emissiveIntensity > 1) material.emissive.set(hex).multiplyScalar(0.7);
    else if (material.emissive) material.emissive.set(hex).multiplyScalar(0.15);
  });
  log("accessory", "recoloured", `accessory=${accessoryId} main=${colours.main} accent=${colours.accent ?? "-"}`);
}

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

  /** "full": head to toe (the companion). "waist-up": the top half, for the cashier behind her counter. */
  private readonly framing: "full" | "waist-up";

  constructor(mount: HTMLDivElement, framing: "full" | "waist-up" = "full") {
    this.mount = mount;
    this.framing = framing;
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
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(mount);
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
  /** Where across the canvas she stands (0..1): the middle of her own space, which is narrower than the canvas. */
  private standAt = 0.5;
  /** A move she was in the middle of when her model was swapped: resumed at the same moment on the new one. */
  private resume: { name: string; time: number; at: number } | null = null;
  private resizeObserver: ResizeObserver | null = null;

  /** The motor's current clip (its fields are private; read-only peek, nothing is written through this). */
  private motorClip(): { name: string | null; action: THREE.AnimationAction | null } {
    const motor = this.motor as unknown as { currentAnimationName: string | null; currentAnimationAction: THREE.AnimationAction | null };
    return { name: motor.currentAnimationName, action: motor.currentAnimationAction };
  }

  /** True while she is doing a move (anything but standing idle); the motor goes back to idle when a move ends. */
  isMoving(): boolean {
    const { name } = this.motorClip();
    return name !== null && name !== "idle" && name !== "idle_stand";
  }

  /** A move is protected from being cut off for its first few seconds; after that a new move blends in, so a
   * long dance never holds her other reactions up. */
  private static readonly PROTECT_S = 4;
  private isMidMove(): boolean {
    if (!this.isMoving()) return false;
    const { action } = this.motorClip();
    return !action || action.time < ClosetStage.PROTECT_S;
  }

  /** `ownModel`: load the character's own model, never a prepared wardrobe body (the cashier is not dressed). */
  async show(entry: CompanionManifestEntry, look: WardrobeSelection, ownModel = false, accessoryColours?: AccessoryColours): Promise<"ready" | "fallback" | "stale"> {
    const token = ++this.loadToken;
    const started = performance.now();
    const isStale = () => this.disposed || token !== this.loadToken;
    let modelUrl = ownModel ? entry.vrmUrl : ClosetStage.modelUrlFor(entry);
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
    if (accessoryColours && look.accessoryId !== "none") recolourAccessory(vrm.scene, look.accessoryId, accessoryColours);
    vrm.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) mesh.frustumCulled = false;
    });
    const previous = this.vrm;
    const before = this.motorClip();
    const carry = this.isMoving() && before.name
      ? { name: before.name, time: before.action?.time ?? 0, at: performance.now() }
      : null;
    this.motor.attachVrm(vrm, this.scene, this.mount.clientWidth, this.mount.clientHeight, entry.companionConfig);
    this.vrm = vrm;
    this.frameFullBody();
    // Attaching starts her idle loop, which would wipe a move asked for while this look was loading
    // (dressing her reloads the model). Replay that move on the new model.
    if (carry) {
      this.motor.playAnimation(carry.name, { loop: false });
      this.resume = carry;
      log("move", "carried-over", `move=${carry.name} at_s=${carry.time.toFixed(2)}`);
    } else if (this.lastMove && this.lastMove.at > this.attachedAt && performance.now() - this.lastMove.at < 3000) {
      this.motor.playAnimation(this.lastMove.name, { loop: false });
      log("move", "replayed", `move=${this.lastMove.name} after_load_ms=${Math.round(performance.now() - this.lastMove.at)}`);
    }
    this.attachedAt = performance.now();
    this.entry = entry;
    if (previous) VRMUtils.deepDispose(previous.scene);
    log("look", "shown", `companion=${entry.id} outfit=${look.outfitId} tint=${look.outfitMaterialVariant?.tint ?? "-"} head=${look.accessoryId} model=${modelUrl} ms=${Math.round(performance.now() - started)}`);
    return result;
  }

  /** Starts a move unless she is in the middle of one: cutting a move off mid-way looks unnatural. */
  playAnimation(name: string): boolean {
    if (this.isMidMove()) {
      log("move", "skipped", `move=${name} busy=${this.motorClip().name}`);
      return false;
    }
    this.lastMove = { name, at: performance.now() };
    if (!this.vrm) return true;
    this.motor.playAnimation(name, { loop: false });
    return true;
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
    // Leave room around her so her head does not touch the top of the card.
    const pad = 28;
    // Only her own space (the canvas also reaches over the panel's edge).
    const srcW = source.width * Math.min(1, this.standAt * 2);
    const scale = Math.min(out.width / srcW, (out.height - pad * 2) / source.height);
    const w = srcW * scale;
    const h = source.height * scale;
    ctx.drawImage(source, 0, 0, srcW, source.height, (out.width - w) / 2, out.height - pad - h, w, h);
    return out.toDataURL("image/png");
  }

  resize(): void {
    // The closet frame is CSS-scaled: lay the canvas out at the mount's own (unscaled) size, and draw it at
    // the size it really appears on screen so she stays sharp.
    const w = Math.max(1, this.mount.clientWidth);
    const h = Math.max(1, this.mount.clientHeight);
    const onScreen = this.mount.getBoundingClientRect().width / w || 1;
    const space = this.mount.parentElement?.clientWidth ?? w;
    this.standAt = Math.min(0.5, space / 2 / w);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio * onScreen, 2.5));
    this.renderer.setSize(w, h, true);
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
    if (this.framing === "waist-up") {
      // Frame from her skeleton, not the bounding box: hair pieces, halos and props can make the box far
      // bigger than her body. Head top to just below the hips; the counter covers the bottom.
      const head = vrm.humanoid?.getNormalizedBoneNode("head")?.getWorldPosition(new THREE.Vector3());
      const hips = vrm.humanoid?.getNormalizedBoneNode("hips")?.getWorldPosition(new THREE.Vector3());
      if (head && hips && head.y > hips.y) {
        const top = head.y + (head.y - hips.y) * 0.45;
        const bottom = hips.y - (head.y - hips.y) * 0.12;
        size.y = top - bottom;
        center.set(hips.x, (top + bottom) / 2, hips.z);
      } else {
        size.y *= 0.55;
        center.y = box.max.y - size.y / 2;
        log("frame", "fallback", "no head/hips bones; framing from the bounding box");
      }
    }
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const byHeight = (size.y * 1.08) / 2 / Math.tan(fov / 2);
    // Height only: at attach she is still in her T-pose, so her bounding box is as wide as her arm span.
    const distance = byHeight;
    // The canvas reaches past her own space (over the panel's edge) so a dance is never cut off; aim the camera
    // so she stands at the middle of her space, not the middle of the canvas.
    const visibleWidth = 2 * Math.tan(fov / 2) * distance * this.camera.aspect;
    const sideways = (0.5 - this.standAt) * visibleWidth;
    this.camera.position.set(center.x + sideways, center.y, center.z + distance);
    this.camera.lookAt(center.x + sideways, center.y, center.z);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.disposed = true;
    this.resizeObserver?.disconnect();
    cancelAnimationFrame(this.frame);
    this.motor.dispose();
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Once the carried-over move's clip is playing on the new model, jump it to where the old model was. */
  private applyResume(): void {
    const resume = this.resume;
    if (!resume) return;
    const { name, action } = this.motorClip();
    const waited = (performance.now() - resume.at) / 1000;
    if (name !== resume.name || waited > 3) {
      this.resume = null;
      log("move", "resume-dropped", `move=${resume.name} now=${name ?? "-"} waited_s=${waited.toFixed(2)}`);
      return;
    }
    // Detaching the old model cleared the motor's action, so the first action now is the carried move.
    if (!action) return;
    const duration = action.getClip().duration;
    action.time = Math.min(duration - 0.05, resume.time + waited);
    this.resume = null;
    log("move", "resumed", `move=${resume.name} at_s=${action.time.toFixed(2)} of_s=${duration.toFixed(2)}`);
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
    this.applyResume();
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

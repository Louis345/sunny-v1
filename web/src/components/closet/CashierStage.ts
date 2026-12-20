/**
 * The store's cashier on the kiosk's own VRM loader and CompanionMotor (idle loop, one-shot moves), framed waist-up
 * behind her counter. She is never dressed and never speaks. A model is in her T-pose until its idle clip plays, so
 * `isPosed()` says when she may be shown (owner 12/7: she was seen standing in a T-pose).
 */
import * as THREE from "three";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { CompanionMotor } from "../../companion/CompanionMotor";
import type { CompanionManifestEntry } from "../../companion/companions.generated";
import { cashierFrame } from "./cashierRoster";
import { loadCompanionVrm } from "../../utils/loadCompanionVrm";

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [closet-cashier] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

export class CashierStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
  private readonly motor = new CompanionMotor();
  private readonly clock = new THREE.Clock();
  private readonly mount: HTMLDivElement;
  private readonly resizeObserver: ResizeObserver;
  private vrm: VRM | null = null;
  private entry: CompanionManifestEntry | null = null;
  private loadToken = 0;
  private frame = 0;
  private disposed = false;

  constructor(mount: HTMLDivElement) {
    this.mount = mount;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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

  /** Her own model (never a dressable body). Resolves "stale" when a newer cashier replaced her mid-load. */
  async show(entry: CompanionManifestEntry): Promise<"ready" | "stale"> {
    const token = ++this.loadToken;
    const vrm = await loadCompanionVrm(entry.vrmUrl, { webgpu: false });
    if (this.disposed || token !== this.loadToken) {
      VRMUtils.deepDispose(vrm.scene);
      return "stale";
    }
    vrm.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) mesh.frustumCulled = false;
    });
    const previous = this.vrm;
    this.motor.attachVrm(vrm, this.scene, this.mount.clientWidth, this.mount.clientHeight, entry.companionConfig);
    this.vrm = vrm;
    this.entry = entry;
    this.frameWaistUp();
    if (previous) VRMUtils.deepDispose(previous.scene);
    return "ready";
  }

  /** True once a clip drives her bones (idle or a move): before that she stands in her T-pose. */
  isPosed(): boolean {
    const motor = this.motor as unknown as { currentAnimationAction: THREE.AnimationAction | null };
    return Boolean(this.vrm && motor.currentAnimationAction);
  }

  /** A one-shot move (wave, bow), only once she is posed; the motor returns to her idle afterwards. */
  playMove(name: string): boolean {
    if (!this.isPosed()) {
      log("move", "skipped", `move=${name} reason=not-posed`);
      return false;
    }
    this.motor.playAnimation(name, { loop: false });
    return true;
  }

  private resize(): void {
    const w = Math.max(1, this.mount.clientWidth);
    const h = Math.max(1, this.mount.clientHeight);
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.motor.syncCameraToMount(w, h);
    this.frameWaistUp();
  }

  /** Head top to just below the hips, from her skeleton (hair and props can make her bounding box far bigger). */
  private frameWaistUp(): void {
    const vrm = this.vrm;
    if (!vrm) return;
    vrm.scene.updateMatrixWorld(true);
    const head = vrm.humanoid?.getNormalizedBoneNode("head")?.getWorldPosition(new THREE.Vector3());
    const hips = vrm.humanoid?.getNormalizedBoneNode("hips")?.getWorldPosition(new THREE.Vector3());
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    if (head && hips && head.y > hips.y) {
      const { top, bottom } = cashierFrame(this.entry?.id ?? "", head.y, hips.y);
      size.y = top - bottom;
      center.set(hips.x, (top + bottom) / 2, hips.z);
    } else {
      const box = new THREE.Box3().setFromObject(vrm.scene);
      if (box.isEmpty()) return;
      box.getSize(size);
      box.getCenter(center);
      size.y *= 0.55;
      center.y = box.max.y - size.y / 2;
      log("frame", "fallback", "no head/hips bones; framing from the bounding box");
    }
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const distance = (size.y * 1.08) / 2 / Math.tan(fov / 2);
    this.camera.position.set(center.x, center.y, center.z + distance);
    this.camera.lookAt(center.x, center.y, center.z);
    this.camera.updateProjectionMatrix();
  }

  private tick(): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.motor.tick({
      dt, dtMs: dt * 1000, companionEvents: [], companion: this.entry?.companionConfig ?? null,
      childId: null, toggledOff: false, activeNodeScreen: null, analyser: null,
    });
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    this.resizeObserver.disconnect();
    cancelAnimationFrame(this.frame);
    this.motor.dispose();
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

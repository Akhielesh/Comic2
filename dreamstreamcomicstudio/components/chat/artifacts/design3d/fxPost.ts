import { FramebufferTexture, HalfFloatType, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

// How a frame reaches the screen. At full quality the scene is drawn into a wide-range buffer with smoothed
// edges, bright things bleed light around them (bloom), and the result is mapped to the screen's range. A
// device that cannot keep up is stepped down: first to no smoothing and fewer pixels, then to a plain draw
// with no bloom at all. A change of look fades from a picture of the last frame instead of snapping.

export interface Bloom {
  strength: number;
  radius: number;
  /** Only light brighter than this bleeds. */
  threshold: number;
}

/** 2: bloom and smoothed edges. 1: bloom, fewer pixels. 0: a plain draw. */
export type Quality = 0 | 1 | 2;

/** Slower than this many milliseconds a frame, for this many frames in a row, steps the quality down. */
const SLOW_MS = 40;
const SLOW_FRAMES = 36;
const FADE_MS = 320;

const FADE_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FADE_FRAGMENT = `
uniform sampler2D uFrame;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uFrame, vUv).rgb, uAlpha);
}`;

export class PostFx {
  quality: Quality = 2;
  /** True when even the plain draw is slow: the stage then stops moving by itself and draws only on demand. */
  struggling = false;
  /** Held at one quality (a test page, a person's choice): the slow-device check is off. */
  private pinned = false;
  private composer: EffectComposer | null = null;
  private scenePass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private slow = 0;
  private lastFrame = 0;
  private frame: FramebufferTexture | null = null;
  private fadeFrom = 0;
  private fadeQuad: FullScreenQuad | null = null;
  private fadeMaterial: ShaderMaterial | null = null;

  constructor(private renderer: WebGLRenderer) {}

  /** The most pixels per CSS pixel at this quality. */
  private cap(): number {
    return this.quality === 2 ? 2 : this.quality === 1 ? 1.25 : 1;
  }

  setQuality(quality: Quality, pin = true): void {
    this.pinned = pin;
    if (pin) this.struggling = false;
    if (quality === this.quality) return;
    this.quality = quality;
    this.drop();
    this.setSize(this.width, this.height);
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.ratio = Math.min(window.devicePixelRatio || 1, this.cap());
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer?.setPixelRatio(this.ratio);
    this.composer?.setSize(this.width, this.height);
    this.endFade();
  }

  /** The canvas in device pixels. */
  pixels(target: Vector2): Vector2 {
    return this.renderer.getDrawingBufferSize(target);
  }

  get pixelRatio(): number {
    return this.ratio;
  }

  private build(scene: Scene, camera: Camera): void {
    const gl = this.renderer;
    // Wide-range buffers need an extension most devices have; without it, bloom still works on plain ones.
    const wide = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    const size = gl.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, {
      type: wide ? HalfFloatType : UnsignedByteType,
      samples: this.quality === 2 ? 4 : 0,
      stencilBuffer: true
    });
    this.composer = new EffectComposer(gl, target);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(this.width, this.height);
    this.scenePass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(new Vector2(size.x, size.y), 1, 0.5, 1);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  private drop(): void {
    if (!this.composer) return;
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.composer = null;
    this.scenePass = null;
    this.bloomPass = null;
  }

  /**
   * Draw one frame. `moving` says frames are coming one after another (an animation is running), which is when
   * their pace says something about the device.
   */
  render(scene: Scene, camera: Camera, bloom: Bloom | null, now: number, moving: boolean): void {
    if (moving && !this.pinned && !this.struggling && this.lastFrame) {
      const took = now - this.lastFrame;
      // A long gap is a pause (a hidden tab, a scroll), not a slow device.
      if (took > SLOW_MS && took < 400) this.slow += 1;
      else if (took <= SLOW_MS) this.slow = Math.max(0, this.slow - 1);
      if (this.slow >= SLOW_FRAMES) {
        this.slow = 0;
        if (this.quality === 0) this.struggling = true;
        else {
          this.quality = (this.quality - 1) as Quality;
          this.drop();
          this.setSize(this.width, this.height);
        }
      }
    }
    this.lastFrame = moving ? now : 0;

    if (this.quality === 0) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
    } else {
      try {
        if (!this.composer) this.build(scene, camera);
        if (this.scenePass) this.scenePass.camera = camera;
        if (this.bloomPass) {
          this.bloomPass.enabled = bloom !== null;
          if (bloom) {
            this.bloomPass.strength = bloom.strength;
            this.bloomPass.radius = bloom.radius;
            this.bloomPass.threshold = bloom.threshold;
          }
        }
        this.composer?.render();
      } catch {
        // The buffers could not be made or used on this device: draw plainly from now on.
        this.quality = 0;
        this.pinned = true;
        this.drop();
        this.setSize(this.width, this.height);
        this.renderer.setRenderTarget(null);
        this.renderer.render(scene, camera);
      }
    }
    this.drawFade(now);
  }

  /** Keep a picture of what is on screen now (call straight after a frame), to fade from. */
  capture(now: number): void {
    try {
      const size = this.renderer.getDrawingBufferSize(new Vector2());
      if (!this.frame || this.frame.image.width !== size.x || this.frame.image.height !== size.y) {
        this.frame?.dispose();
        this.frame = new FramebufferTexture(size.x, size.y);
      }
      this.renderer.setRenderTarget(null);
      this.renderer.copyFramebufferToTexture(this.frame);
      this.fadeFrom = now;
    } catch {
      this.endFade();
    }
  }

  get fading(): boolean {
    return this.fadeFrom > 0;
  }

  private endFade(): void {
    this.fadeFrom = 0;
  }

  private drawFade(now: number): void {
    if (!this.fadeFrom || !this.frame) return;
    const t = (now - this.fadeFrom) / FADE_MS;
    if (t >= 1) {
      this.endFade();
      return;
    }
    if (!this.fadeMaterial) {
      this.fadeMaterial = new ShaderMaterial({
        uniforms: { uFrame: { value: null }, uAlpha: { value: 1 } },
        vertexShader: FADE_VERTEX,
        fragmentShader: FADE_FRAGMENT,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      this.fadeQuad = new FullScreenQuad(this.fadeMaterial);
    }
    this.fadeMaterial.uniforms.uFrame.value = this.frame;
    // Ease out: the new look shows through quickly, then settles.
    this.fadeMaterial.uniforms.uAlpha.value = (1 - Math.max(0, t)) ** 2;
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(null);
    this.fadeQuad?.render(this.renderer);
    this.renderer.autoClear = auto;
  }

  dispose(): void {
    this.drop();
    this.frame?.dispose();
    this.fadeMaterial?.dispose();
    this.fadeQuad?.dispose();
  }
}

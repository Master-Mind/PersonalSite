import { Camera } from "@babylonjs/core/Cameras/camera";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Buffer } from "@babylonjs/core/Buffers/buffer";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Scene } from "@babylonjs/core/scene";
import { ENEMY, MISSILE, type WeaponId } from "./config";
import { type Art, CELL_PX, COLUMNS, drawSheet, FRAME, GUTTER_PX, ROWS, SHEET } from "./sprites";
import {
  alienColor,
  alienKind,
  FLASH_TIME,
  MUZZLE_Z,
  SMOKE,
  SPARK,
  SPLAT,
  type View,
  type World,
} from "./world";

// The camera looks down at the true isometric angle and never turns. Instead
// of yawing it 45 degrees, the ground tiles are drawn as diamonds: the picture
// is the same, and "right" on screen stays the x axis in the game rules.
const SIN = 1 / Math.sqrt(3);
const COS = Math.sqrt(2 / 3);

/**
 * Numbers per sprite: x, height, y, size, angle, width scale, frame, flash.
 * Flash goes from 1 (white) through 0 (as drawn) down to -1 (black).
 */
const STRIDE = 8;
const TILE = 56;
/** How far the player is pulled toward the camera, so nearby crowds can't bury them. */
const PLAYER_PULL = 24;
/** Narrower stages zoom out to fit at least this many world units across. */
const MIN_VIEW_WIDTH = 640;

const SPRITE_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec4 inst0;
attribute vec4 inst1;
uniform mat4 viewProjection;
varying vec2 vUV;
varying float vFlash;
void main() {
  float frame = inst1.z;
  float centered = step(${FRAME.CENTERED - 0.5}, frame);
  vec2 p = (position.xy - vec2(0.0, 0.5 * centered)) * inst0.w;
  p.x *= inst1.y;
  float s = sin(inst1.x);
  float c = cos(inst1.x);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  // Billboard: spread along the camera's right and up axes. Every corner then
  // has the same depth, so sprites sort cleanly by where they stand.
  vec3 world = vec3(inst0.x + p.x, inst0.y + p.y * ${COS.toFixed(6)}, inst0.z + p.y * ${SIN.toFixed(6)});
  // Moving toward the camera changes what is in front, not the screen position.
  float isPlayer = step(${FRAME.player - 0.5}, frame) * step(frame, ${FRAME.player + 7.5});
  world += vec3(0.0, ${SIN.toFixed(6)}, ${(-COS).toFixed(6)}) * ${PLAYER_PULL}.0 * isPlayer;
  gl_Position = viewProjection * vec4(world, 1.0);
  vec2 cell = vec2(mod(frame + 0.5, ${COLUMNS}.0) - 0.5, floor((frame + 0.5) / ${COLUMNS}.0));
  vec2 inside = vec2(position.x + 0.5, 1.0 - position.y) * ${CELL_PX}.0 + ${GUTTER_PX}.0;
  vUV = (cell * ${CELL_PX + 2 * GUTTER_PX}.0 + inside) / vec2(${SHEET.width}.0, ${SHEET.height}.0);
  vUV.y = 1.0 - vUV.y;
  vFlash = inst1.w;
}`;

const SPRITE_FRAGMENT = `
precision highp float;
varying vec2 vUV;
varying float vFlash;
uniform sampler2D sheet;
void main() {
  vec4 color = texture2D(sheet, vUV);
  if (color.a < 0.5) discard;
  vec3 shaded = color.rgb * (1.0 + min(vFlash, 0.0));
  gl_FragColor = vec4(mix(shaded, vec3(1.0), max(vFlash, 0.0)), 1.0);
}`;

const SHADOW_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec4 inst0;
attribute vec4 inst1;
uniform mat4 viewProjection;
varying vec2 vCorner;
void main() {
  vCorner = vec2(position.x, position.y - 0.5) * 2.0;
  float casts = 1.0 - step(${FRAME.NO_SHADOW - 0.5}, inst1.z);
  float radius = casts * inst0.w * 0.32 / (1.0 + inst0.y / 90.0);
  vec3 world = vec3(inst0.x + vCorner.x * radius, 0.0, inst0.z + vCorner.y * radius);
  gl_Position = viewProjection * vec4(world, 1.0);
}`;

const SHADOW_FRAGMENT = `
precision highp float;
varying vec2 vCorner;
void main() {
  if (dot(vCorner, vCorner) > 1.0) discard;
  gl_FragColor = vec4(0.058, 0.058, 0.070, 1.0);
}`;

const GROUND_VERTEX = `
precision highp float;
attribute vec3 position;
uniform vec2 halfView;
varying vec2 vGround;
void main() {
  vec2 corner = vec2(position.x, position.y - 0.5) * 2.0;
  vGround = corner * halfView;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const GROUND_FRAGMENT = `
precision highp float;
varying vec2 vGround;
uniform vec2 offset;
uniform float linePx;
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
void main() {
  // Tile space: the ground turned 45 degrees.
  vec2 t = (vec2(vGround.x + vGround.y, vGround.y - vGround.x) * 0.70710678 + offset) / ${TILE}.0;
  vec2 cell = mod(floor(t), 256.0);
  vec2 f = fract(t);
  float shade = hash(cell);
  vec3 color = vec3(0.100, 0.102, 0.122) + shade * 0.022;
  if (shade > 0.93) color += vec3(0.022, 0.030, 0.022);
  vec2 edge = min(f, 1.0 - f) * ${TILE}.0;
  float line = 1.0 - smoothstep(0.5 * linePx, 1.5 * linePx, min(edge.x, edge.y));
  gl_FragColor = vec4(mix(color, vec3(0.165, 0.168, 0.200), line), 1.0);
}`;

const PICKUP_FRAME: Record<WeaponId, number> = {
  gun: FRAME.pickupGun,
  mortar: FRAME.pickupMortar,
  missile: FRAME.pickupMissile,
};
const PICKUP_ICON: Record<WeaponId, number> = {
  gun: FRAME.iconGun,
  mortar: FRAME.iconMortar,
  missile: FRAME.iconMissile,
};

export class Renderer {
  readonly engine: Engine;
  readonly view: View = { halfW: 400, halfD: 300 / SIN };
  /** Enemies inside the view on the last draw. */
  enemiesOnScreen = 0;
  /** Canvas pixels, for reporting benchmark results. */
  pixelWidth = 0;
  pixelHeight = 0;

  private readonly scene: Scene;
  private readonly camera: FreeCamera;
  private readonly ground: ShaderMaterial;
  private readonly sprites: Mesh;
  private readonly shadows: Mesh;
  private data = new Float32Array(16384 * STRIDE);
  private buffer: Buffer | null = null;
  private used = 0;
  private unitsPerPx = 1;
  private cssWidth = 0;
  private cssHeight = 0;
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    art: Art,
  ) {
    // No antialiasing: sprites and shadows are cut out pixel by pixel, which it
    // doesn't smooth, so it would only slow things down.
    this.engine = new Engine(canvas, false, {
      stencil: false,
      powerPreference: "high-performance",
    });
    const scene = new Scene(this.engine);
    this.scene = scene;
    scene.clearColor = new Color4(0.067, 0.067, 0.078, 1);
    scene.skipPointerMovePicking = true;
    // Later groups draw over earlier ones without wiping depth.
    for (const group of [1, 2]) scene.setRenderingAutoClearDepthStencil(group, false);

    const camera = new FreeCamera("camera", new Vector3(0, 3000 * SIN, -3000 * COS), scene);
    camera.setTarget(Vector3.Zero());
    camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    camera.minZ = 1;
    camera.maxZ = 8000;
    this.camera = camera;

    const sheet = new DynamicTexture(
      "sheet",
      SHEET,
      scene,
      true,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    drawSheet(sheet.getContext() as unknown as CanvasRenderingContext2D, art);
    sheet.update();

    const material = (
      name: string,
      vertexSource: string,
      fragmentSource: string,
      uniforms: string[],
      samplers: string[] = [],
    ) => {
      const m = new ShaderMaterial(
        name,
        scene,
        { vertexSource, fragmentSource },
        { attributes: ["position", "inst0", "inst1"], uniforms, samplers },
      );
      m.backFaceCulling = false;
      return m;
    };
    const quad = (name: string, m: ShaderMaterial, group: number) => {
      const mesh = new Mesh(name, scene);
      const shape = new VertexData();
      shape.positions = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0];
      shape.indices = [0, 1, 2, 0, 2, 3];
      shape.applyToMesh(mesh);
      mesh.material = m;
      mesh.renderingGroupId = group;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      return mesh;
    };

    this.ground = new ShaderMaterial(
      "ground",
      scene,
      { vertexSource: GROUND_VERTEX, fragmentSource: GROUND_FRAGMENT },
      { attributes: ["position"], uniforms: ["halfView", "offset", "linePx"] },
    );
    this.ground.backFaceCulling = false;
    this.ground.disableDepthWrite = true;
    quad("ground", this.ground, 0);

    const shadow = material("shadow", SHADOW_VERTEX, SHADOW_FRAGMENT, ["viewProjection"]);
    shadow.disableDepthWrite = true;
    this.shadows = quad("shadows", shadow, 1);

    const sprite = material("sprite", SPRITE_VERTEX, SPRITE_FRAGMENT, ["viewProjection"], ["sheet"]);
    sprite.setTexture("sheet", sheet);
    this.sprites = quad("sprites", sprite, 2);

    this.allocate();
    this.resize();
  }

  resize() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width === 0 || height === 0) return;
    this.cssWidth = width;
    this.cssHeight = height;
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.engine.resize();
    this.pixelWidth = this.engine.getRenderWidth();
    this.pixelHeight = this.engine.getRenderHeight();
    this.unitsPerPx = Math.max(1, MIN_VIEW_WIDTH / width);
    const halfW = (width / 2) * this.unitsPerPx;
    const halfH = (height / 2) * this.unitsPerPx;
    this.view.halfW = halfW;
    this.view.halfD = halfH / SIN;
    this.camera.orthoLeft = -halfW;
    this.camera.orthoRight = halfW;
    this.camera.orthoTop = halfH;
    this.camera.orthoBottom = -halfH;
    this.ground.setVector2("halfView", new Vector2(this.view.halfW, this.view.halfD));
    this.ground.setFloat("linePx", this.unitsPerPx);
  }

  /**
   * Ground offset from the player for a point in the canvas (CSS pixels). Aims
   * at muzzle height, so shots pass under the cursor rather than below it.
   */
  toGround(x: number, y: number) {
    const right = (x - this.cssWidth / 2) * this.unitsPerPx;
    const up = (this.cssHeight / 2 - y) * this.unitsPerPx;
    return { x: right, y: (up - MUZZLE_Z * COS) / SIN };
  }

  draw(world: World, showPlayer = true) {
    this.fill(world, showPlayer);
    this.buffer!.updateDirectly(this.data, 0, this.used);
    this.sprites.forcedInstanceCount = this.used;
    this.shadows.forcedInstanceCount = this.used;

    // Shaking moves the picture, not the aim.
    const shake = this.calm ? 0 : world.shake * world.shake * 9;
    const sx = Math.sin(world.time * 71) * shake;
    const sy = Math.cos(world.time * 83) * shake;
    this.camera.position.set(sx, 3000 * SIN + sy, -3000 * COS);

    // Wrap the ground pattern so its numbers stay small far from the start.
    const period = TILE * 256;
    const px = world.px + sx;
    const py = world.py + sy;
    const u = ((px + py) * Math.SQRT1_2) % period;
    const v = ((py - px) * Math.SQRT1_2) % period;
    this.ground.setVector2("offset", new Vector2(u, v));
    this.scene.render();
  }

  dispose() {
    this.scene.dispose();
    this.engine.dispose();
  }

  private allocate() {
    const old = this.buffer;
    const buffer = new Buffer(this.engine, this.data, true, STRIDE, false, true);
    for (const mesh of [this.shadows, this.sprites]) {
      mesh.setVerticesBuffer(buffer.createVertexBuffer("inst0", 0, 4, STRIDE, true));
      mesh.setVerticesBuffer(buffer.createVertexBuffer("inst1", 4, 4, STRIDE, true));
    }
    this.buffer = buffer;
    old?.dispose();
  }

  /** Makes room for this many sprites, growing the buffers if needed. */
  private reserve(sprites: number) {
    if (sprites * STRIDE <= this.data.length) return;
    let size = this.data.length;
    while (size < sprites * STRIDE) size *= 2;
    const bigger = new Float32Array(size);
    bigger.set(this.data);
    this.data = bigger;
    this.allocate();
  }

  // Everything is placed relative to the player, who is always at the center.
  private add(
    x: number,
    z: number,
    y: number,
    size: number,
    angle: number,
    width: number,
    frame: number,
    flash: number,
  ) {
    const { data } = this;
    const o = this.used++ * STRIDE;
    data[o] = x;
    data[o + 1] = z;
    data[o + 2] = y;
    data[o + 3] = size;
    data[o + 4] = angle;
    data[o + 5] = width;
    data[o + 6] = frame;
    data[o + 7] = flash;
  }

  /** Icon and arrow at the edge of the view, pointing at something outside it. */
  private addMarker(x: number, y: number, icon: number) {
    // Worked out in screen space: right and up from the center of the view.
    const up = y * SIN;
    const halfH = this.view.halfD * SIN;
    const scale = Math.min((this.view.halfW - 44) / Math.abs(x), (halfH - 44) / Math.abs(up));
    const angle = Math.atan2(up, x);
    // Moving toward the camera leaves the screen position alone but puts the
    // marker in front of the crowd.
    const near = 1500;
    const place = (right: number, above: number, size: number, turn: number, frame: number) =>
      this.add(right, above * COS + near * SIN, above * SIN - near * COS, size, turn, 1, frame, 0);
    place(x * scale, up * scale, 28, 0, icon);
    place(x * scale + Math.cos(angle) * 24, up * scale + Math.sin(angle) * 24, 26, angle, FRAME.marker);
  }

  private fill(world: World, showPlayer: boolean) {
    this.used = 0;
    const { halfW, halfD } = this.view;
    const { px, py, time } = world;
    this.reserve(
      world.count +
        world.corpses +
        world.particles +
        world.bullets +
        world.shells.length +
        world.missiles.length +
        world.flashes.length +
        world.pickups.length * 2 +
        2,
    );

    // Enemies
    const { ex, ey, etilt, eflash, eseed, count } = world;
    const marginX = 2 + ENEMY.radius * 2;
    const marginY = 5 + ENEMY.radius * 5;
    let onScreen = 0;
    for (let i = 0; i < count; i++) {
      const x = ex[i] - px;
      const y = ey[i] - py;
      const ax = x < 0 ? -x : x;
      const ay = y < 0 ? -y : y;
      if (ax > halfW + marginX || ay > halfD + marginY) continue;
      if (ax <= halfW && ay <= halfD) onScreen++;
      const seed = eseed[i];
      const tilt = etilt[i];
      const facing = x > 0 ? -1 : 1;
      const step = Math.floor((time * 7 + seed * 97) % 4);
      const size = ENEMY.radius * (2.3 + seed * 0.5);
      const frame = FRAME.enemy + alienKind(seed) * 16 + alienColor(seed) * 4 + step;
      // Tips backward, away from the player it was walking toward.
      const lean = tilt * (Math.PI / 2) * facing;
      // Slightly different shades keep a packed crowd readable.
      const flash = eflash[i] > 0 ? eflash[i] * 0.7 : -0.2 * ((seed * 7.3) % 1);
      this.add(x, 0, y, size, lean, facing, frame, flash);
    }
    this.enemiesOnScreen = onScreen;

    // Thrown enemies: squeezing the width back and forth reads as a spin
    // around the vertical axis, with a slower tumble on top.
    const { cx, cy, cz, cage, cspin, cseed } = world;
    for (let i = 0; i < world.corpses; i++) {
      const age = cage[i];
      if (age === 0) continue;
      this.add(
        cx[i] - px,
        cz[i] + 11,
        cy[i] - py,
        23,
        cspin[i] * age * 0.18,
        Math.cos(cspin[i] * age),
        FRAME.corpse + alienKind(cseed[i]) * 4 + alienColor(cseed[i]),
        Math.max(0, 0.7 - age * 5),
      );
    }

    // Pickups, with a pointer at the edge of the view for ones out of sight
    for (const p of world.pickups) {
      const x = p.x - px;
      const y = p.y - py;
      if (Math.abs(x) <= halfW && Math.abs(y) <= halfD) {
        this.add(x, 3 + Math.sin(p.age * 4) * 3, y, 26, 0, 1, PICKUP_FRAME[p.kind], 0);
        continue;
      }
      this.addMarker(x, y, PICKUP_ICON[p.kind]);
    }

    // Player, flashing white after a hit
    if (showPlayer) {
      const hurt = world.invuln > 0 && !world.invincible;
      const flash = hurt && Math.sin(world.invuln * 40) > 0 ? 0.75 : 0;
      const bob = world.moving ? 1 + Math.sin(time * 14) : 0;
      // One picture per eighth of a turn, counted from the right.
      const aim = Math.atan2((world.aimY - py) * SIN, world.aimX - px);
      const turn = (Math.round((aim * 4) / Math.PI) + 8) % 8;
      this.add(0, bob, 0, 38, 0, 1, FRAME.player + turn, flash);
    }

    // Bullets
    const { bx, by, bvx, bvy } = world;
    for (let i = 0; i < world.bullets; i++) {
      const angle = Math.atan2(bvy[i] * SIN, bvx[i]);
      this.add(bx[i] - px, MUZZLE_Z, by[i] - py, 13, angle, 1, FRAME.bullet, 0);
    }

    for (const s of world.shells) {
      this.add(s.x - px, s.z, s.y - py, 15, s.age * 6, 1, FRAME.shell, 0);
    }

    for (const m of world.missiles) {
      const vx = Math.cos(m.heading) * MISSILE.speed;
      const vy = Math.sin(m.heading) * MISSILE.speed * SIN + m.vz * COS;
      this.add(m.x - px, m.z, m.y - py, 22, Math.atan2(vy, vx), 1, FRAME.missile, 0);
    }

    // Splats play their frames. The rest shrinks away instead of fading, so
    // nothing needs blending.
    const { qx, qy, qz, qlife, qmax, qsize, qkind } = world;
    for (let i = 0; i < world.particles; i++) {
      if (qlife[i] <= 0) continue;
      const kind = qkind[i];
      const left = qlife[i] / qmax[i];
      let frame = kind === SMOKE ? FRAME.smoke : FRAME.spark;
      let size = qsize[i];
      if (kind > SPARK) frame = FRAME.splat + (kind - SPLAT) * 6 + Math.min(5, Math.floor((1 - left) * 6));
      else size *= Math.min(1, left * 1.6);
      this.add(qx[i] - px, qz[i], qy[i] - py, size, 0, 1, frame, 0);
    }

    for (const f of world.flashes) {
      const frame = FRAME.explosion + Math.min(11, Math.floor((f.age / FLASH_TIME) * 12));
      // Pulled toward the camera, so the crowd in front doesn't hide it.
      this.add(f.x - px, 10 + 60 * SIN, f.y - py - 60 * COS, f.size, 0, 1, frame, 0);
    }
  }
}


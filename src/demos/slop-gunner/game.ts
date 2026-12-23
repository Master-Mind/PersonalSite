import { Application, Container, Graphics, Text } from "pixi.js";

// Logical playfield size. Canvas is scaled with CSS to fit its container.
const W = 800;
const H = 600;

const COLORS = {
  bg: 0x111114,
  grid: 0x1c1c22,
  player: 0x6ea8fe,
  barrel: 0xd6e6ff,
  bullet: 0xf5f5f5,
  heal: 0x5fe0c0,
  text: 0xededed,
  muted: 0xa0a0a0,
  hpEmpty: 0x2a2a2c,
  hpFull: 0xe0607e,
};

const PLAYER_R = 12;
const PLAYER_SPEED = 240;
const MAX_HP = 5;
const FIRE_COOLDOWN = 0.12;
const BULLET_SPEED = 650;
const BULLET_R = 3;
const INVULN_TIME = 1;
const HI_KEY = "slop-gunner-hi";

type EnemyKind = "blob" | "dart" | "brute";

const KINDS: Record<
  EnemyKind,
  { r: number; hp: number; speed: number; score: number; color: number }
> = {
  blob: { r: 14, hp: 1, speed: 80, score: 10, color: 0x9bd468 },
  dart: { r: 10, hp: 1, speed: 170, score: 15, color: 0xe0607e },
  brute: { r: 20, hp: 5, speed: 50, score: 40, color: 0xc98f3d },
};

interface Enemy {
  g: Graphics;
  kind: EnemyKind;
  x: number;
  y: number;
  kx: number; // knockback velocity
  ky: number;
  r: number;
  hp: number;
  speed: number;
  flash: number;
  wobble: number;
}

interface Bullet {
  g: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface Particle {
  g: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface Pickup {
  g: Graphics;
  x: number;
  y: number;
  life: number;
}

type State = "title" | "playing" | "paused" | "over";

function readHi(): number {
  try {
    return Number(localStorage.getItem(HI_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeHi(value: number) {
  try {
    localStorage.setItem(HI_KEY, String(value));
  } catch {
    /* storage unavailable */
  }
}

function makeEnemyGraphic(kind: EnemyKind): Graphics {
  const { r, color } = KINDS[kind];
  const g = new Graphics();
  if (kind === "blob") {
    g.circle(0, 0, r).fill(color);
    g.circle(-5, -3, 3).fill(COLORS.bg);
    g.circle(5, -3, 3).fill(COLORS.bg);
  } else if (kind === "dart") {
    g.poly([r + 4, 0, -r, -r * 0.8, -r * 0.4, 0, -r, r * 0.8]).fill(color);
  } else {
    g.roundRect(-r, -r, r * 2, r * 2, 6).fill(color);
    g.rect(-r + 6, -5, r * 2 - 12, 5).fill(COLORS.bg);
  }
  return g;
}

/**
 * Mounts Slop Gunner into `host`. Resolves to a cleanup function.
 */
export async function mountSlopGunner(host: HTMLElement): Promise<() => void> {
  const app = new Application();
  await app.init({
    width: W,
    height: H,
    background: COLORS.bg,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });

  const canvas = app.canvas;
  canvas.style.width = "100%";
  canvas.style.height = "auto";
  canvas.style.display = "block";
  canvas.style.touchAction = "none";
  host.appendChild(canvas);

  const coarse = window.matchMedia("(pointer: coarse)").matches;

  // ---- Scene graph -------------------------------------------------------
  const world = new Container();
  const hud = new Container();
  const overlay = new Container();
  app.stage.addChild(world, hud, overlay);

  const grid = new Graphics();
  for (let x = 0; x <= W; x += 40) grid.moveTo(x, 0).lineTo(x, H);
  for (let y = 0; y <= H; y += 40) grid.moveTo(0, y).lineTo(W, y);
  grid.stroke({ width: 1, color: COLORS.grid });
  world.addChild(grid);

  const pickupLayer = new Container();
  const enemyLayer = new Container();
  const bulletLayer = new Container();
  const particleLayer = new Container();

  const player = new Container();
  const playerBody = new Graphics()
    .rect(4, -3, 16, 6)
    .fill(COLORS.barrel)
    .circle(0, 0, PLAYER_R)
    .fill(COLORS.player);
  player.addChild(playerBody);
  player.position.set(W / 2, H / 2);

  world.addChild(pickupLayer, enemyLayer, bulletLayer, player, particleLayer);

  const font = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const scoreText = new Text({
    text: "",
    style: { fontFamily: font, fontSize: 18, fill: COLORS.text },
  });
  scoreText.position.set(16, 12);
  const hpBar = new Graphics();
  hpBar.position.set(W - 16 - MAX_HP * 20, 16);
  hud.addChild(scoreText, hpBar);

  const shade = new Graphics().rect(0, 0, W, H).fill({ color: 0x000000, alpha: 0.6 });
  const titleText = new Text({
    text: "",
    style: {
      fontFamily: font,
      fontSize: 56,
      fontWeight: "bold",
      fill: COLORS.text,
      align: "center",
    },
  });
  titleText.anchor.set(0.5);
  titleText.position.set(W / 2, H / 2 - 60);
  const subText = new Text({
    text: "",
    style: {
      fontFamily: font,
      fontSize: 18,
      fill: COLORS.muted,
      align: "center",
      lineHeight: 28,
    },
  });
  subText.anchor.set(0.5, 0);
  subText.position.set(W / 2, H / 2);
  overlay.addChild(shade, titleText, subText);

  // ---- Game state --------------------------------------------------------
  let state: State = "title";
  let px = W / 2;
  let py = H / 2;
  let hp = MAX_HP;
  let score = 0;
  let hi = readHi();
  let elapsed = 0;
  let spawnTimer = 0;
  let fireTimer = 0;
  let invuln = 0;
  let shake = 0;
  let overDelay = 0;

  let enemies: Enemy[] = [];
  let bullets: Bullet[] = [];
  let particles: Particle[] = [];
  let pickups: Pickup[] = [];

  // Input
  const keys = new Set<string>();
  let aimX = W / 2 + 100;
  let aimY = H / 2;
  let firing = false;
  let touchActive = false;
  let touchX = 0;
  let touchY = 0;

  const controlsHelp = coarse
    ? "Drag to move · auto-fire at nearest slop"
    : "WASD / arrows move · mouse aim · click or space shoot\nP / Esc pause";

  function showOverlay(title: string, sub: string) {
    titleText.text = title;
    subText.text = sub;
    overlay.visible = true;
  }

  function wave() {
    return 1 + Math.floor(elapsed / 30);
  }

  function updateHud() {
    scoreText.text = `Score ${score}   Wave ${wave()}   Best ${hi}`;
    hpBar.clear();
    for (let i = 0; i < MAX_HP; i++) {
      hpBar.rect(i * 20, 0, 14, 14).fill(i < hp ? COLORS.hpFull : COLORS.hpEmpty);
    }
  }

  function clearEntities() {
    for (const list of [enemies, bullets, particles, pickups]) {
      for (const e of list) e.g.destroy();
    }
    enemies = [];
    bullets = [];
    particles = [];
    pickups = [];
  }

  function start() {
    clearEntities();
    px = W / 2;
    py = H / 2;
    hp = MAX_HP;
    score = 0;
    elapsed = 0;
    spawnTimer = 0.5;
    fireTimer = 0;
    invuln = 0;
    shake = 0;
    player.alpha = 1;
    state = "playing";
    overlay.visible = false;
    updateHud();
  }

  function pause() {
    if (state !== "playing") return;
    state = "paused";
    firing = false;
    touchActive = false;
    keys.clear();
    showOverlay("PAUSED", coarse ? "Tap to resume" : "Click or press P to resume");
  }

  function resume() {
    if (state !== "paused") return;
    state = "playing";
    overlay.visible = false;
  }

  function gameOver() {
    state = "over";
    overDelay = 0.6;
    firing = false;
    if (score > hi) {
      hi = score;
      writeHi(hi);
    }
    updateHud();
    showOverlay(
      "SLOPPED",
      `Score ${score} · Wave ${wave()} · Best ${hi}\n\n${coarse ? "Tap" : "Click"} to try again`,
    );
  }

  function burst(x: number, y: number, color: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 180;
      const g = new Graphics().rect(-2, -2, 4, 4).fill(color);
      g.position.set(x, y);
      particleLayer.addChild(g);
      const life = 0.35 + Math.random() * 0.35;
      particles.push({
        g,
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life,
        maxLife: life,
      });
    }
  }

  function pickKind(): EnemyKind {
    const roll = Math.random();
    if (elapsed > 45 && roll < 0.15) return "brute";
    if (elapsed > 20 && roll < 0.4) return "dart";
    return "blob";
  }

  function spawnEnemy() {
    const kind = pickKind();
    const def = KINDS[kind];
    const side = Math.floor(Math.random() * 4);
    const pad = def.r + 4;
    let x = 0;
    let y = 0;
    if (side === 0) [x, y] = [Math.random() * W, -pad];
    else if (side === 1) [x, y] = [W + pad, Math.random() * H];
    else if (side === 2) [x, y] = [Math.random() * W, H + pad];
    else [x, y] = [-pad, Math.random() * H];

    const g = makeEnemyGraphic(kind);
    g.position.set(x, y);
    enemyLayer.addChild(g);
    const speedScale = Math.min(1.6, 1 + elapsed * 0.004);
    enemies.push({
      g,
      kind,
      x,
      y,
      kx: 0,
      ky: 0,
      r: def.r,
      hp: def.hp,
      speed: def.speed * speedScale,
      flash: 0,
      wobble: Math.random() * Math.PI * 2,
    });
  }

  function spawnPickup(x: number, y: number) {
    const g = new Graphics()
      .rect(-8, -3, 16, 6)
      .fill(COLORS.heal)
      .rect(-3, -8, 6, 16)
      .fill(COLORS.heal);
    g.position.set(x, y);
    pickupLayer.addChild(g);
    pickups.push({ g, x, y, life: 8 });
  }

  function fire(angle: number) {
    const a = angle + (Math.random() - 0.5) * 0.08;
    const g = new Graphics().circle(0, 0, BULLET_R).fill(COLORS.bullet);
    const x = px + Math.cos(a) * (PLAYER_R + 8);
    const y = py + Math.sin(a) * (PLAYER_R + 8);
    g.position.set(x, y);
    bulletLayer.addChild(g);
    bullets.push({
      g,
      x,
      y,
      vx: Math.cos(a) * BULLET_SPEED,
      vy: Math.sin(a) * BULLET_SPEED,
      life: 1.2,
    });
  }

  function nearestEnemy(maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bestD = maxDist * maxDist;
    for (const e of enemies) {
      const d = (e.x - px) ** 2 + (e.y - py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // ---- Main loop ---------------------------------------------------------
  function update(dt: number) {
    elapsed += dt;

    // Movement
    let mx = 0;
    let my = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) my -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) my += 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;
    if (touchActive) {
      const dx = touchX - px;
      const dy = touchY - py;
      const d = Math.hypot(dx, dy);
      if (d > 6) {
        const f = Math.min(1, d / 60);
        mx = (dx / d) * f;
        my = (dy / d) * f;
      }
    }
    const ml = Math.hypot(mx, my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }
    px = Math.max(PLAYER_R, Math.min(W - PLAYER_R, px + mx * PLAYER_SPEED * dt));
    py = Math.max(PLAYER_R, Math.min(H - PLAYER_R, py + my * PLAYER_SPEED * dt));
    player.position.set(px, py);

    // Aim + fire
    let aim = Math.atan2(aimY - py, aimX - px);
    let wantFire = firing || keys.has("Space");
    if (coarse) {
      const target = nearestEnemy(420);
      if (target) aim = Math.atan2(target.y - py, target.x - px);
      wantFire = !!target;
    }
    player.rotation = aim;
    fireTimer -= dt;
    if (wantFire && fireTimer <= 0) {
      fire(aim);
      fireTimer = FIRE_COOLDOWN;
    }

    // Spawning
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnEnemy();
      spawnTimer = Math.max(0.28, 1.1 - elapsed * 0.012);
    }

    // Bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      b.g.position.set(b.x, b.y);
      let dead = b.life <= 0 || b.x < -10 || b.x > W + 10 || b.y < -10 || b.y > H + 10;
      if (!dead) {
        for (const e of enemies) {
          if (e.hp <= 0) continue;
          const rr = e.r + BULLET_R;
          if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 < rr * rr) {
            e.hp -= 1;
            e.flash = 0.08;
            const push = e.kind === "brute" ? 60 : 180;
            const bl = Math.hypot(b.vx, b.vy);
            e.kx += (b.vx / bl) * push;
            e.ky += (b.vy / bl) * push;
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        b.g.destroy();
        bullets.splice(i, 1);
      }
    }

    // Enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.hp <= 0) {
        const def = KINDS[e.kind];
        score += def.score;
        burst(e.x, e.y, def.color, e.kind === "brute" ? 18 : 10);
        if (Math.random() < 0.06 && hp < MAX_HP) spawnPickup(e.x, e.y);
        e.g.destroy();
        enemies.splice(i, 1);
        continue;
      }
      const dx = px - e.x;
      const dy = py - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.x += ((dx / d) * e.speed + e.kx) * dt;
      e.y += ((dy / d) * e.speed + e.ky) * dt;
      const decay = Math.exp(-8 * dt);
      e.kx *= decay;
      e.ky *= decay;
      e.g.position.set(e.x, e.y);

      if (e.kind === "dart") e.g.rotation = Math.atan2(dy, dx);
      if (e.kind === "blob") {
        e.wobble += dt * 8;
        const s = Math.sin(e.wobble) * 0.08;
        e.g.scale.set(1 + s, 1 - s);
      }
      e.flash = Math.max(0, e.flash - dt);
      e.g.alpha = e.flash > 0 ? 0.4 : 1;

      const rr = e.r + PLAYER_R - 2;
      if (invuln <= 0 && d < rr) {
        hp -= 1;
        invuln = INVULN_TIME;
        shake = 0.3;
        e.kx -= (dx / d) * 300;
        e.ky -= (dy / d) * 300;
        burst(px, py, COLORS.player, 12);
        if (hp <= 0) {
          gameOver();
          return;
        }
      }
    }

    // Pickups
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.life -= dt;
      p.g.rotation += dt * 2;
      p.g.alpha = p.life < 2 ? (Math.sin(p.life * 20) > 0 ? 1 : 0.3) : 1;
      const got = (p.x - px) ** 2 + (p.y - py) ** 2 < (PLAYER_R + 10) ** 2;
      if (got) {
        hp = Math.min(MAX_HP, hp + 1);
        burst(p.x, p.y, COLORS.heal, 8);
      }
      if (got || p.life <= 0) {
        p.g.destroy();
        pickups.splice(i, 1);
      }
    }

    // Player invulnerability blink
    invuln = Math.max(0, invuln - dt);
    player.alpha = invuln > 0 && Math.sin(invuln * 30) > 0 ? 0.35 : 1;

    updateHud();
  }

  function updateParticles(dt: number) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.g.destroy();
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.g.position.set(p.x, p.y);
      p.g.alpha = p.life / p.maxLife;
    }
  }

  app.ticker.add(ticker => {
    const dt = Math.min(ticker.deltaMS / 1000, 0.05);
    if (state === "playing") update(dt);
    if (state !== "paused") updateParticles(dt);
    if (state === "over") overDelay = Math.max(0, overDelay - dt);

    shake = Math.max(0, shake - dt);
    const s = shake * 20;
    world.position.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  });

  // ---- Input -------------------------------------------------------------
  function toWorld(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * W) / r.width,
      y: ((e.clientY - r.top) * H) / r.height,
    };
  }

  function onPointerDown(e: PointerEvent) {
    e.preventDefault();
    host.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released; capture is best-effort */
    }
    const p = toWorld(e);
    if (state === "title") return start();
    if (state === "over") {
      if (overDelay <= 0) start();
      return;
    }
    if (state === "paused") return resume();

    if (e.pointerType === "mouse") {
      aimX = p.x;
      aimY = p.y;
      if (e.button === 0) firing = true;
    } else {
      touchActive = true;
      touchX = p.x;
      touchY = p.y;
    }
  }

  function onPointerMove(e: PointerEvent) {
    const p = toWorld(e);
    if (e.pointerType === "mouse") {
      aimX = p.x;
      aimY = p.y;
    } else if (touchActive) {
      touchX = p.x;
      touchY = p.y;
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerType === "mouse") firing = false;
    else touchActive = false;
  }

  const GAME_KEYS = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Space",
  ]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.code === "KeyP" || e.code === "Escape") {
      if (state === "playing") pause();
      else if (state === "paused") resume();
      return;
    }
    if (e.code === "Enter" || e.code === "Space") {
      if (state === "title" || (state === "over" && overDelay <= 0)) {
        e.preventDefault();
        start();
        return;
      }
      if (state === "paused") {
        e.preventDefault();
        resume();
        return;
      }
    }
    if (GAME_KEYS.has(e.code)) {
      e.preventDefault();
      keys.add(e.code);
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    keys.delete(e.code);
  }

  function onBlur() {
    keys.clear();
    pause();
  }

  function onVisibility() {
    if (document.hidden) pause();
  }

  const noMenu = (e: Event) => e.preventDefault();

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("contextmenu", noMenu);
  host.addEventListener("keydown", onKeyDown);
  host.addEventListener("blur", onBlur);
  window.addEventListener("keyup", onKeyUp);
  document.addEventListener("visibilitychange", onVisibility);

  updateHud();
  showOverlay(
    "SLOP GUNNER",
    `${controlsHelp}\n\n${coarse ? "Tap" : "Click"} to start`,
  );

  return () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("contextmenu", noMenu);
    host.removeEventListener("keydown", onKeyDown);
    host.removeEventListener("blur", onBlur);
    window.removeEventListener("keyup", onKeyUp);
    document.removeEventListener("visibilitychange", onVisibility);
    app.destroy(true, { children: true });
  };
}

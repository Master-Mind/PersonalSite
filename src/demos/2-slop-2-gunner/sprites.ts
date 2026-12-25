// Sprite sheet, put together at startup from the pictures in public/assets, plus
// a few basic shapes. Keep it in step with sheet.rs in the Rust version.

/** The part of a cell that gets drawn. Shapes are laid out on a 64 pixel grid. */
export const CELL_PX = 96;
/** Empty space around it, so small copies don't blend with their neighbors. */
export const GUTTER_PX = 4;
export const COLUMNS = 16;
export const ROWS = 8;
const PITCH = CELL_PX + 2 * GUTTER_PX;
export const SHEET = { width: COLUMNS * PITCH, height: ROWS * PITCH };

// Order matters to the shader (see render.ts): frames before CENTERED stand on
// their base and tip over around it, the rest spin around their middle. Frames
// before NO_SHADOW cast a shadow.
export const FRAME = {
  enemy: 0, // 3 kinds, 4 colors each, 4 steps each
  player: 48, // 8 directions, counterclockwise from the right
  pickupGun: 56,
  pickupMortar: 57,
  pickupMissile: 58,
  CENTERED: 59,
  corpse: 59, // 3 kinds, 4 colors each
  shell: 71,
  missile: 72,
  NO_SHADOW: 73,
  bullet: 73,
  smoke: 74,
  spark: 75,
  marker: 76,
  // Copies of the pickups for the edge of the screen: centered, no shadow.
  iconGun: 77,
  iconMortar: 78,
  iconMissile: 79,
  splat: 80, // 4 colors, 6 steps each
  explosion: 104, // 12 steps
};

const INK = "#14141a";

const FOLDER = "/assets/2-slop-2-gunner/";
const COLORS = ["g", "p", "r", "y"];
const FILES = [
  "robot",
  "explosion",
  "pickups/gun",
  "pickups/mortar",
  "pickups/missile",
  ...COLORS.flatMap(c => [1, 2, 3].map(kind => `aliens/alien${kind}_${c}`)),
  ...COLORS.map(c => `aliens/splat_${c}`),
];

/** The pictures by file name. */
export type Art = Map<string, HTMLImageElement>;

export async function loadArt(): Promise<Art> {
  const load = async (name: string) => {
    const image = new Image();
    image.src = `${FOLDER}${name}.png`;
    await image.decode();
    return [name, image] as const;
  };
  return new Map(await Promise.all(FILES.map(load)));
}

/** Which cells of the 32 pixel alien pictures to show, 3 per row or 2 for the last kind. */
const STEPS = [
  [0, 2, 4, 6],
  [0, 2, 3, 5],
  [0, 1, 2, 3],
];
const SPLAT_STEPS = [1, 3, 4, 5, 6, 7];
/** Column and row of each direction in the 70 x 85 pixel robot picture. */
const DIRECTIONS = [
  [2, 1],
  [2, 0],
  [1, 0],
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 2],
];

export function drawSheet(ctx: CanvasRenderingContext2D, art: Art) {
  ctx.imageSmoothingEnabled = false;
  const at = (frame: number, draw: (c: CanvasRenderingContext2D) => void) => {
    ctx.save();
    ctx.translate(
      (frame % COLUMNS) * PITCH + GUTTER_PX,
      Math.floor(frame / COLUMNS) * PITCH + GUTTER_PX,
    );
    ctx.beginPath();
    ctx.rect(0, 0, CELL_PX, CELL_PX);
    ctx.clip();
    ctx.scale(CELL_PX / 64, CELL_PX / 64);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    draw(ctx);
    ctx.restore();
  };
  /** Copies a 32 pixel square, counted along the rows of the picture. */
  const tile = (frame: number, name: string, step: number) =>
    at(frame, c => {
      const image = art.get(name)!;
      const columns = image.width / 32;
      const [x, y] = [step % columns, Math.floor(step / columns)];
      c.drawImage(image, x * 32, y * 32, 32, 32, 0, 0, 64, 64);
    });

  COLORS.forEach((color, i) => {
    STEPS.forEach((steps, kind) => {
      const name = `aliens/alien${kind + 1}_${color}`;
      steps.forEach((step, k) => tile(FRAME.enemy + kind * 16 + i * 4 + k, name, step));
      tile(FRAME.corpse + kind * 4 + i, name, steps[1]);
    });
    SPLAT_STEPS.forEach((step, k) => tile(FRAME.splat + i * 6 + k, `aliens/splat_${color}`, step));
  });
  // These two at their own size: one of their pixels is one in the sheet.
  const px = 64 / CELL_PX;
  DIRECTIONS.forEach(([x, y], i) =>
    at(FRAME.player + i, c =>
      c.drawImage(art.get("robot")!, x * 70, y * 85, 70, 80, 14 * px, 16 * px, 70 * px, 80 * px),
    ),
  );
  for (let i = 0; i < 12; i++) {
    at(FRAME.explosion + i, c => c.drawImage(art.get("explosion")!, i * 96, 0, 96, 96, 0, 0, 64, 64));
  }

  for (const [frames, name, color] of [
    [[FRAME.pickupGun, FRAME.iconGun], "pickups/gun", "#f2d15c"],
    [[FRAME.pickupMortar, FRAME.iconMortar], "pickups/mortar", "#f08a4b"],
    [[FRAME.pickupMissile, FRAME.iconMissile], "pickups/missile", "#e0607e"],
  ] as const) {
    const image = art.get(name)!;
    // Four sheet pixels per pixel, in the middle of the crate.
    const [w, h] = [image.width * 4 * px, image.height * 4 * px];
    for (const frame of frames) {
      at(frame, c => {
        crate(c, color);
        c.drawImage(image, Math.round((32 - w / 2) / px) * px, Math.round((35 - h / 2) / px) * px, w, h);
      });
    }
  }

  at(FRAME.shell, c => {
    c.fillStyle = "#5a5a66";
    circle(c, 32, 32, 22);
    c.fill();
    c.stroke();
    c.fillStyle = "#b9b9c6";
    circle(c, 25, 25, 6);
    c.fill();
  });
  at(FRAME.missile, c => {
    c.fillStyle = "#f08a4b";
    c.beginPath();
    c.moveTo(16, 25);
    c.lineTo(4, 32);
    c.lineTo(16, 39);
    c.fill();
    c.fillStyle = "#ededed";
    c.beginPath();
    c.moveTo(16, 22);
    c.lineTo(42, 22);
    c.quadraticCurveTo(56, 26, 60, 32);
    c.quadraticCurveTo(56, 38, 42, 42);
    c.lineTo(16, 42);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = "#e0607e";
    c.fillRect(20, 24, 8, 16);
  });
  at(FRAME.bullet, c => {
    c.fillStyle = "#f2d15c";
    c.beginPath();
    c.roundRect(6, 24, 52, 16, 8);
    c.fill();
    c.fillStyle = "#fffbe8";
    c.beginPath();
    c.roundRect(26, 27, 30, 10, 5);
    c.fill();
  });
  at(FRAME.smoke, c => {
    c.fillStyle = "#77747c";
    circle(c, 32, 32, 27);
    c.fill();
    c.fillStyle = "#98949c";
    circle(c, 28, 27, 18);
    c.fill();
  });
  at(FRAME.spark, c => {
    c.fillStyle = "#ffcf5c";
    circle(c, 32, 32, 26);
    c.fill();
  });
  at(FRAME.marker, c => {
    c.fillStyle = "#ededed";
    c.beginPath();
    c.moveTo(54, 32);
    c.lineTo(18, 12);
    c.lineTo(26, 32);
    c.lineTo(18, 52);
    c.closePath();
    c.fill();
    c.stroke();
  });
}

function circle(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
}

function crate(c: CanvasRenderingContext2D, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(9, 12, 46, 46, 8);
  c.fill();
  c.stroke();
}

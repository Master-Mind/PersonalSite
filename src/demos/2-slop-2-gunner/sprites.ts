// Sprite sheet, drawn from basic shapes at startup. Swapping in real art later
// means loading an image with the same layout instead of calling drawSheet.

export const CELL_PX = 64;
export const COLUMNS = 8;
export const ROWS = 4;

// Order matters to the shader (see render.ts): frames before CENTERED stand on
// their base and tip over around it, the rest spin around their middle. Frames
// before NO_SHADOW cast a shadow.
export const FRAME = {
  enemy: 0, // walk cycle, 4 frames
  player: 4, // walk cycle, 2 frames
  pickupGun: 6,
  pickupMortar: 7,
  pickupMissile: 8,
  CENTERED: 9,
  corpse: 9,
  shell: 10,
  missile: 11,
  NO_SHADOW: 12,
  gun: 12,
  bullet: 13,
  chunk: 14,
  smoke: 15,
  spark: 16,
  flash: 17,
  marker: 18,
  // Copies of the pickup icons for the edge of the screen: centered, no shadow.
  iconGun: 19,
  iconMortar: 20,
  iconMissile: 21,
};

const INK = "#14141a";
const SLOP = "#9bd468";
const SLOP_DARK = "#6fa544";
const SLOP_PALE = "#dcf2b0";
const PLAYER_BLUE = "#6ea8fe";

export function drawSheet(ctx: CanvasRenderingContext2D) {
  const at = (frame: number, draw: (c: CanvasRenderingContext2D) => void) => {
    ctx.save();
    ctx.translate(
      (frame % COLUMNS) * CELL_PX,
      Math.floor(frame / COLUMNS) * CELL_PX,
    );
    ctx.beginPath();
    ctx.rect(0, 0, CELL_PX, CELL_PX);
    ctx.clip();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    draw(ctx);
    ctx.restore();
  };

  for (let i = 0; i < 4; i++) at(FRAME.enemy + i, c => blob(c, i, false));
  at(FRAME.corpse, c => blob(c, 1, true));
  for (let i = 0; i < 2; i++) at(FRAME.player + i, c => player(c, i));

  for (const frame of [FRAME.pickupGun, FRAME.iconGun]) {
    at(frame, c => {
      crate(c, "#f2d15c");
      c.fillStyle = INK;
      for (const x of [22, 32, 42]) {
        c.beginPath();
        c.roundRect(x - 3, 24, 6, 22, 3);
        c.fill();
      }
    });
  }
  for (const frame of [FRAME.pickupMortar, FRAME.iconMortar]) {
    at(frame, c => {
      crate(c, "#f08a4b");
      c.fillStyle = INK;
      circle(c, 32, 37, 9);
      c.fill();
      c.fillRect(30, 22, 4, 8);
    });
  }
  for (const frame of [FRAME.pickupMissile, FRAME.iconMissile]) {
    at(frame, c => {
      crate(c, "#e0607e");
      c.fillStyle = INK;
      c.beginPath();
      c.moveTo(32, 20);
      c.lineTo(39, 32);
      c.lineTo(39, 48);
      c.lineTo(25, 48);
      c.lineTo(25, 32);
      c.fill();
    });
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
  at(FRAME.gun, c => {
    c.fillStyle = "#d6e6ff";
    c.beginPath();
    c.roundRect(30, 26, 28, 12, 4);
    c.fill();
    c.stroke();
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
  at(FRAME.chunk, c => {
    c.fillStyle = SLOP;
    circle(c, 32, 32, 24);
    c.fill();
    c.stroke();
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
  at(FRAME.flash, c => {
    for (const [r, color] of [
      [29, "#f08a4b"],
      [23, "#ffcf5c"],
      [15, "#fffbe8"],
    ] as const) {
      c.fillStyle = color;
      circle(c, 32, 32, r);
      c.fill();
    }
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

/** The enemy: a blob on two feet, facing right. */
function blob(c: CanvasRenderingContext2D, step: number, dead: boolean) {
  const swing = [0, 1, 0, -1][step];
  const squash = step % 2;
  c.fillStyle = SLOP_DARK;
  for (const [x, lift] of [
    [23, swing],
    [41, -swing],
  ]) {
    c.beginPath();
    c.roundRect(x - 7, 50 - Math.max(0, lift) * 5, 14, 10, 4);
    c.fill();
    c.stroke();
  }
  const top = 10 + squash * 3;
  c.fillStyle = dead ? SLOP_PALE : SLOP;
  c.beginPath();
  c.roundRect(9 - squash, top, 46 + squash * 2, 55 - top, [22, 22, 12, 12]);
  c.fill();
  c.stroke();

  const eyes = top + 20;
  if (dead) {
    c.lineWidth = 4;
    for (const x of [27, 43]) {
      c.beginPath();
      c.moveTo(x - 4, eyes - 4);
      c.lineTo(x + 4, eyes + 4);
      c.moveTo(x + 4, eyes - 4);
      c.lineTo(x - 4, eyes + 4);
      c.stroke();
    }
    return;
  }
  c.fillStyle = INK;
  for (const x of [28, 44]) {
    circle(c, x, eyes, 4.5);
    c.fill();
  }
  c.beginPath();
  c.moveTo(21, eyes - 10);
  c.lineTo(32, eyes - 6);
  c.moveTo(51, eyes - 10);
  c.lineTo(40, eyes - 6);
  c.stroke();
}

function player(c: CanvasRenderingContext2D, step: number) {
  c.fillStyle = "#3f6fc0";
  for (const [x, lift] of [
    [25, step],
    [39, 1 - step],
  ]) {
    c.beginPath();
    c.roundRect(x - 6, 46 - lift * 4, 12, 14, 4);
    c.fill();
    c.stroke();
  }
  c.fillStyle = PLAYER_BLUE;
  c.beginPath();
  c.roundRect(14, 4, 36, 48, 16);
  c.fill();
  c.stroke();
  c.fillStyle = INK;
  c.beginPath();
  c.roundRect(26, 14, 25, 10, 5);
  c.fill();
}

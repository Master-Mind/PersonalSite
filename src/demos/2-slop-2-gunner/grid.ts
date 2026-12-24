// Collision lookup for things on the ground plane. Every enemy is filed under
// the cell it stands in, so finding what is near a point only means reading a
// few cells. Cell coordinates wrap, which lets the map be any size with a
// fixed amount of memory: enemies very far apart can share a cell, and the
// distance check that every caller does anyway rules them out.

const BITS = 8;
const CELLS = 1 << BITS;
const MASK = CELLS - 1;

export class WrapGrid {
  /** Width of a cell. Set on rebuild, a little wider than enemies push apart to. */
  size = 12;
  /** First enemy in each cell, or -1. */
  readonly head = new Int32Array(CELLS * CELLS).fill(-1);
  /** Next enemy in the same cell, or -1. */
  readonly next: Int32Array;
  /** Cell each enemy was filed under. */
  readonly cellOf: Int32Array;

  constructor(capacity: number) {
    this.next = new Int32Array(capacity);
    this.cellOf = new Int32Array(capacity);
  }

  /** Cell for integer cell coordinates, which may be negative or huge. */
  cell(cx: number, cy: number) {
    return (cx & MASK) | ((cy & MASK) << BITS);
  }

  /** Files every enemy. `spacing` is the distance that `separate` will use. */
  rebuild(x: Float32Array, y: Float32Array, count: number, spacing: number) {
    // Pairs are only looked for in touching cells, so cells can't be smaller.
    const size = (this.size = Math.max(8, spacing + 1));
    const { head, next, cellOf } = this;
    head.fill(-1);
    for (let i = 0; i < count; i++) {
      const c =
        (Math.floor(x[i] / size) & MASK) | ((Math.floor(y[i] / size) & MASK) << BITS);
      cellOf[i] = c;
      next[i] = head[c];
      head[c] = i;
    }
  }

  /**
   * Pushes overlapping enemies apart. Each pair is visited once: the rest of
   * i's own cell list, then the four neighbor cells "ahead" of it.
   */
  separate(x: Float32Array, y: Float32Array, count: number, spacing: number, stiffness: number) {
    const { head, next, cellOf } = this;
    const min2 = spacing * spacing;
    for (let i = 0; i < count; i++) {
      const c = cellOf[i];
      const cx = c & MASK;
      const cy = c >> BITS;
      const right = (cx + 1) & MASK;
      const up = ((cy + 1) & MASK) << BITS;
      let xi = x[i];
      let yi = y[i];
      for (let k = 0; k < 5; k++) {
        let j: number;
        if (k === 0) j = next[i];
        else if (k === 1) j = head[right | (cy << BITS)];
        else if (k === 2) j = head[((cx - 1) & MASK) | up];
        else if (k === 3) j = head[cx | up];
        else j = head[right | up];
        for (; j !== -1; j = next[j]) {
          let dx = x[j] - xi;
          const dy = y[j] - yi;
          let d2 = dx * dx + dy * dy;
          if (d2 >= min2) continue;
          if (d2 < 1e-6) {
            // Same spot: pick a side so the pair can come apart.
            dx = 0.01;
            d2 = 1e-4;
          }
          const d = Math.sqrt(d2);
          const push = ((spacing - d) / d) * stiffness;
          xi -= dx * push;
          yi -= dy * push;
          x[j] += dx * push;
          y[j] += dy * push;
        }
      }
      x[i] = xi;
      y[i] = yi;
    }
  }
}

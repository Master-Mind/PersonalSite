//! Collision lookup for things on the ground plane. Every enemy is filed under
//! the cell it stands in, so finding what is near a point only means reading a
//! few cells. Cell coordinates wrap, which lets the map be any size with a
//! fixed amount of memory: enemies very far apart can share a cell, and the
//! distance check that every caller does anyway rules them out.

use crate::floor_i32;

const BITS: u32 = 8;
const CELLS: usize = 1 << BITS;
const MASK: i32 = CELLS as i32 - 1;

/// Marks an empty cell, or the end of a cell's list.
pub const NONE: u32 = u32::MAX;

pub struct WrapGrid {
    /// Width of a cell. Set on rebuild, a little wider than enemies push apart to.
    pub size: f64,
    /// First enemy in each cell.
    pub head: Box<[u32; CELLS * CELLS]>,
    /// Next enemy in the same cell.
    pub next: Vec<u32>,
    /// Cell each enemy was filed under.
    cell_of: Vec<u32>,
}

impl WrapGrid {
    pub fn new(capacity: usize) -> Self {
        Self {
            size: 12.0,
            head: vec![NONE; CELLS * CELLS]
                .into_boxed_slice()
                .try_into()
                .unwrap(),
            next: vec![0; capacity],
            cell_of: vec![0; capacity],
        }
    }

    /// Cell for integer cell coordinates, which may be negative or huge.
    #[inline(always)]
    pub fn cell(cx: i32, cy: i32) -> usize {
        ((cx & MASK) | ((cy & MASK) << BITS)) as usize
    }

    /// Files every enemy. `spacing` is the distance that `separate` will use.
    pub fn rebuild(&mut self, x: &[f32], y: &[f32], spacing: f64) {
        // Pairs are only looked for in touching cells, so cells can't be smaller.
        self.size = (spacing + 1.0).max(8.0);
        let size = self.size;
        self.head.fill(NONE);
        let slots = self.next.iter_mut().zip(self.cell_of.iter_mut());
        for (i, ((&x, &y), (next, cell_of))) in x.iter().zip(y).zip(slots).enumerate() {
            let c = Self::cell(floor_i32(x as f64 / size), floor_i32(y as f64 / size));
            *cell_of = c as u32;
            *next = self.head[c];
            self.head[c] = i as u32;
        }
    }

    /// Pushes overlapping enemies apart. Each pair is visited once: the rest of
    /// i's own cell list, then the four neighbor cells "ahead" of it.
    pub fn separate(&self, x: &mut [f32], y: &mut [f32], spacing: f64, stiffness: f64) {
        let count = x.len();
        assert!(y.len() == count && self.next.len() >= count && self.cell_of.len() >= count);
        let next = &self.next[..count];
        let min2 = spacing * spacing;
        for i in 0..count {
            let c = self.cell_of[i] as i32;
            let cx = c & MASK;
            let cy = c >> BITS;
            let lists = [
                next[i],
                self.head[Self::cell(cx + 1, cy)],
                self.head[Self::cell(cx - 1, cy + 1)],
                self.head[Self::cell(cx, cy + 1)],
                self.head[Self::cell(cx + 1, cy + 1)],
            ];
            let mut xi = x[i] as f64;
            let mut yi = y[i] as f64;
            for first in lists {
                let mut j = first;
                while j != NONE {
                    let n = j as usize;
                    j = next[n];
                    let mut dx = x[n] as f64 - xi;
                    let dy = y[n] as f64 - yi;
                    let mut d2 = dx * dx + dy * dy;
                    if d2 >= min2 {
                        continue;
                    }
                    if d2 < 1e-6 {
                        // Same spot: pick a side so the pair can come apart.
                        dx = 0.01;
                        d2 = 1e-4;
                    }
                    let d = d2.sqrt();
                    let push = ((spacing - d) / d) * stiffness;
                    xi -= dx * push;
                    yi -= dy * push;
                    x[n] = (x[n] as f64 + dx * push) as f32;
                    y[n] = (y[n] as f64 + dy * push) as f32;
                }
            }
            x[i] = xi as f32;
            y[i] = yi as f32;
        }
    }
}

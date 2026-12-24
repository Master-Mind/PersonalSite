//! Sprite sheet, drawn from basic shapes at startup: the same shapes, in the
//! same places, as `sprites.ts` in the TypeScript version.

use slop_rules::sprites::frame;
use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Paint, Path, PathBuilder, Pixmap, Rect, Stroke, Transform,
};

pub const CELL: u32 = 64;
pub const COLUMNS: u32 = 8;
pub const ROWS: u32 = 4;
/// Half-size copies for drawing small sprites, down to 8 pixels per cell.
/// Smaller ones would blend neighboring cells together.
pub const MIP_LEVELS: u32 = 4;

const INK: u32 = 0x14141a;
const SLOP: u32 = 0x9bd468;
const SLOP_DARK: u32 = 0x6fa544;
const SLOP_PALE: u32 = 0xdcf2b0;
const PLAYER_BLUE: u32 = 0x6ea8fe;

/// One cell of the sheet to draw in.
struct Cell<'a> {
    sheet: &'a mut Pixmap,
    transform: Transform,
}

impl Cell<'_> {
    fn paint(color: u32) -> Paint<'static> {
        let [_, r, g, b] = color.to_be_bytes();
        let mut paint = Paint {
            anti_alias: true,
            ..Default::default()
        };
        paint.set_color(Color::from_rgba8(r, g, b, 255));
        paint
    }

    fn fill(&mut self, path: &Path, color: u32) {
        let paint = Self::paint(color);
        self.sheet
            .fill_path(path, &paint, FillRule::Winding, self.transform, None);
    }

    fn outline(&mut self, path: &Path) {
        let stroke = Stroke {
            width: 4.0,
            line_cap: LineCap::Round,
            line_join: LineJoin::Round,
            ..Default::default()
        };
        self.sheet
            .stroke_path(path, &Self::paint(INK), &stroke, self.transform, None);
    }

    fn fill_outlined(&mut self, path: &Path, color: u32) {
        self.fill(path, color);
        self.outline(path);
    }
}

fn circle(x: f32, y: f32, r: f32) -> Path {
    PathBuilder::from_circle(x, y, r).unwrap()
}

fn rect(x: f32, y: f32, w: f32, h: f32) -> Path {
    PathBuilder::from_rect(Rect::from_xywh(x, y, w, h).unwrap())
}

/// Rectangle with a top and a bottom corner radius.
fn round_rect(x: f32, y: f32, w: f32, h: f32, top: f32, bottom: f32) -> Path {
    // How far a curve's handles reach to look like a quarter circle.
    const K: f32 = 0.447_715;
    let (right, base) = (x + w, y + h);
    let mut p = PathBuilder::new();
    p.move_to(x + top, y);
    p.line_to(right - top, y);
    p.cubic_to(right - top * K, y, right, y + top * K, right, y + top);
    p.line_to(right, base - bottom);
    p.cubic_to(
        right,
        base - bottom * K,
        right - bottom * K,
        base,
        right - bottom,
        base,
    );
    p.line_to(x + bottom, base);
    p.cubic_to(x + bottom * K, base, x, base - bottom * K, x, base - bottom);
    p.line_to(x, y + top);
    p.cubic_to(x, y + top * K, x + top * K, y, x + top, y);
    p.close();
    p.finish().unwrap()
}

fn polygon(points: &[(f32, f32)]) -> Path {
    let mut p = PathBuilder::new();
    p.move_to(points[0].0, points[0].1);
    for &(x, y) in &points[1..] {
        p.line_to(x, y);
    }
    p.close();
    p.finish().unwrap()
}

fn lines(segments: &[[f32; 4]]) -> Path {
    let mut p = PathBuilder::new();
    for &[x0, y0, x1, y1] in segments {
        p.move_to(x0, y0);
        p.line_to(x1, y1);
    }
    p.finish().unwrap()
}

/// Every mip level of the sheet as RGBA bytes, largest first.
pub fn draw() -> Vec<u8> {
    let mut sheet = Pixmap::new(COLUMNS * CELL, ROWS * CELL).unwrap();
    let mut at = |frame: u32, draw: &dyn Fn(&mut Cell)| {
        let (x, y) = (frame % COLUMNS * CELL, frame / COLUMNS * CELL);
        let transform = Transform::from_translate(x as f32, y as f32);
        draw(&mut Cell {
            sheet: &mut sheet,
            transform,
        });
    };

    for step in 0..4 {
        at(frame::ENEMY + step, &|c| blob(c, step, false));
    }
    at(frame::CORPSE, &|c| blob(c, 1, true));
    for step in 0..2 {
        at(frame::PLAYER + step, &|c| player(c, step as f32));
    }
    for first in [frame::PICKUP, frame::ICON] {
        at(first, &|c| {
            crate_box(c, 0xf2d15c);
            for x in [22.0, 32.0, 42.0] {
                c.fill(&round_rect(x - 3.0, 24.0, 6.0, 22.0, 3.0, 3.0), INK);
            }
        });
        at(first + 1, &|c| {
            crate_box(c, 0xf08a4b);
            c.fill(&circle(32.0, 37.0, 9.0), INK);
            c.fill(&rect(30.0, 22.0, 4.0, 8.0), INK);
        });
        at(first + 2, &|c| {
            crate_box(c, 0xe0607e);
            let rocket = [
                (32.0, 20.0),
                (39.0, 32.0),
                (39.0, 48.0),
                (25.0, 48.0),
                (25.0, 32.0),
            ];
            c.fill(&polygon(&rocket), INK);
        });
    }
    at(frame::SHELL, &|c| {
        c.fill_outlined(&circle(32.0, 32.0, 22.0), 0x5a5a66);
        c.fill(&circle(25.0, 25.0, 6.0), 0xb9b9c6);
    });
    at(frame::MISSILE, &|c| {
        c.fill(
            &polygon(&[(16.0, 25.0), (4.0, 32.0), (16.0, 39.0)]),
            0xf08a4b,
        );
        let mut body = PathBuilder::new();
        body.move_to(16.0, 22.0);
        body.line_to(42.0, 22.0);
        body.quad_to(56.0, 26.0, 60.0, 32.0);
        body.quad_to(56.0, 38.0, 42.0, 42.0);
        body.line_to(16.0, 42.0);
        body.close();
        c.fill_outlined(&body.finish().unwrap(), 0xededed);
        c.fill(&rect(20.0, 24.0, 8.0, 16.0), 0xe0607e);
    });
    at(frame::GUN, &|c| {
        c.fill_outlined(&round_rect(30.0, 26.0, 28.0, 12.0, 4.0, 4.0), 0xd6e6ff);
    });
    at(frame::BULLET, &|c| {
        c.fill(&round_rect(6.0, 24.0, 52.0, 16.0, 8.0, 8.0), 0xf2d15c);
        c.fill(&round_rect(26.0, 27.0, 30.0, 10.0, 5.0, 5.0), 0xfffbe8);
    });
    at(frame::CHUNK, &|c| {
        c.fill_outlined(&circle(32.0, 32.0, 24.0), SLOP)
    });
    at(frame::SMOKE, &|c| {
        c.fill(&circle(32.0, 32.0, 27.0), 0x77747c);
        c.fill(&circle(28.0, 27.0, 18.0), 0x98949c);
    });
    at(frame::SPARK, &|c| {
        c.fill(&circle(32.0, 32.0, 26.0), 0xffcf5c)
    });
    at(frame::FLASH, &|c| {
        for (r, color) in [(29.0, 0xf08a4b), (23.0, 0xffcf5c), (15.0, 0xfffbe8)] {
            c.fill(&circle(32.0, 32.0, r), color);
        }
    });
    at(frame::MARKER, &|c| {
        let arrow = [(54.0, 32.0), (18.0, 12.0), (26.0, 32.0), (18.0, 52.0)];
        c.fill_outlined(&polygon(&arrow), 0xededed);
    });

    mip_chain(sheet)
}

fn crate_box(c: &mut Cell, color: u32) {
    c.fill_outlined(&round_rect(9.0, 12.0, 46.0, 46.0, 8.0, 8.0), color);
}

/// The enemy: a blob on two feet, facing right.
fn blob(c: &mut Cell, step: u32, dead: bool) {
    let swing = [0.0f32, 1.0, 0.0, -1.0][step as usize];
    let squash = (step % 2) as f32;
    for (x, lift) in [(23.0, swing), (41.0, -swing)] {
        let foot = round_rect(x - 7.0, 50.0 - lift.max(0.0) * 5.0, 14.0, 10.0, 4.0, 4.0);
        c.fill_outlined(&foot, SLOP_DARK);
    }
    let top = 10.0 + squash * 3.0;
    let body = round_rect(
        9.0 - squash,
        top,
        46.0 + squash * 2.0,
        55.0 - top,
        22.0,
        12.0,
    );
    c.fill_outlined(&body, if dead { SLOP_PALE } else { SLOP });

    let eyes = top + 20.0;
    if dead {
        for x in [27.0, 43.0] {
            c.outline(&lines(&[
                [x - 4.0, eyes - 4.0, x + 4.0, eyes + 4.0],
                [x + 4.0, eyes - 4.0, x - 4.0, eyes + 4.0],
            ]));
        }
        return;
    }
    for x in [28.0, 44.0] {
        c.fill(&circle(x, eyes, 4.5), INK);
    }
    c.outline(&lines(&[
        [21.0, eyes - 10.0, 32.0, eyes - 6.0],
        [51.0, eyes - 10.0, 40.0, eyes - 6.0],
    ]));
}

fn player(c: &mut Cell, step: f32) {
    for (x, lift) in [(25.0, step), (39.0, 1.0 - step)] {
        let foot = round_rect(x - 6.0, 46.0 - lift * 4.0, 12.0, 14.0, 4.0, 4.0);
        c.fill_outlined(&foot, 0x3f6fc0);
    }
    c.fill_outlined(&round_rect(14.0, 4.0, 36.0, 48.0, 16.0, 16.0), PLAYER_BLUE);
    c.fill(&round_rect(26.0, 14.0, 25.0, 10.0, 5.0, 5.0), INK);
}

fn mip_chain(sheet: Pixmap) -> Vec<u8> {
    let mut width = sheet.width() as usize;
    // Averaged while colors are still multiplied by alpha, so see-through
    // pixels don't tint the edges.
    let mut level = sheet.take();
    let mut bytes = Vec::new();
    for _ in 0..MIP_LEVELS {
        for pixel in level.chunks_exact(4) {
            let alpha = pixel[3] as u32;
            let whole = |v: u8| (v as u32 * 255 / alpha.max(1)).min(255) as u8;
            bytes.extend([whole(pixel[0]), whole(pixel[1]), whole(pixel[2]), pixel[3]]);
        }
        let (row, half) = (width * 4, width / 2);
        let height = level.len() / row;
        let mut smaller = Vec::with_capacity(level.len() / 4);
        for y in 0..height / 2 {
            for x in 0..half {
                for channel in 0..4 {
                    let i = y * 2 * row + x * 8 + channel;
                    let sum = [i, i + 4, i + row, i + row + 4].map(|i| level[i] as u32);
                    smaller.push((sum.iter().sum::<u32>() / 4) as u8);
                }
            }
        }
        level = smaller;
        width = half;
    }
    bytes
}

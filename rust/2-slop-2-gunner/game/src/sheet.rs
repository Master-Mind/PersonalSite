//! Sprite sheet, put together at startup from the pictures in public/assets, plus
//! a few basic shapes. The same as `sprites.ts` in the TypeScript version.

use crate::outside::picture;
use slop_rules::sprites::frame;
use tiny_skia::{
    Color, ColorU8, FillRule, LineCap, LineJoin, Paint, Path, PathBuilder, Pixmap, Rect, Stroke,
    Transform,
};

/// The part of a cell that gets drawn. Shapes are laid out on a 64 pixel grid.
const CELL: u32 = 96;
/// Empty space around it, so small copies don't blend with their neighbors.
const GUTTER: u32 = 4;
const PITCH: u32 = CELL + 2 * GUTTER;
const COLUMNS: u32 = 16;
const ROWS: u32 = 8;
pub const WIDTH: u32 = COLUMNS * PITCH;
pub const HEIGHT: u32 = ROWS * PITCH;
/// Half-size copies for drawing small sprites. Any smaller ones would blend
/// neighboring cells together.
pub const MIP_LEVELS: u32 = 4;

/// Which cells of the 32 pixel alien pictures to show for each kind.
const STEPS: [[u32; 4]; 3] = [[0, 2, 4, 6], [0, 2, 3, 5], [0, 1, 2, 3]];
const SPLAT_STEPS: [u32; 6] = [1, 3, 4, 5, 6, 7];
/// Column and row of each direction in the 70 x 85 pixel robot picture.
const DIRECTIONS: [(u32, u32); 8] = [
    (2, 1),
    (2, 0),
    (1, 0),
    (0, 0),
    (0, 1),
    (0, 2),
    (1, 2),
    (2, 2),
];

const INK: u32 = 0x14141a;

/// A decoded picture, 4 bytes per pixel.
struct Image {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

impl Image {
    fn load(name: &str) -> Self {
        let file = picture(name);
        let mut decoder = png::Decoder::new(std::io::Cursor::new(file));
        // The files use anything from 16 colors to 16 bits per channel.
        decoder.set_transformations(
            png::Transformations::normalize_to_color8() | png::Transformations::ALPHA,
        );
        let mut reader = decoder.read_info().expect(name);
        let mut rgba = vec![0; reader.output_buffer_size().expect(name)];
        let info = reader.next_frame(&mut rgba).expect(name);
        assert_eq!(info.color_type, png::ColorType::Rgba, "{name}");
        Self {
            width: info.width,
            height: info.height,
            rgba,
        }
    }
}

/// One cell of the sheet to draw in.
struct Cell<'a> {
    sheet: &'a mut Pixmap,
    /// Top left corner in the sheet.
    corner: (u32, u32),
    transform: Transform,
}

impl Cell<'_> {
    /// Copies part of a picture, `scale` sheet pixels per pixel. Both corners are
    /// in pixels. Pixels that are more than half see-through are left out, like
    /// the shader does.
    fn copy(
        &mut self,
        image: &Image,
        (from_x, from_y): (u32, u32),
        (width, height): (u32, u32),
        (to_x, to_y): (u32, u32),
        scale: u32,
    ) {
        let row = self.sheet.width();
        let pixels = self.sheet.pixels_mut();
        for y in 0..height * scale {
            for x in 0..width * scale {
                let i = (from_y + y / scale) * image.width + from_x + x / scale;
                let [r, g, b, a] = image.rgba[i as usize * 4..][..4] else {
                    unreachable!()
                };
                if a >= 128 {
                    let at = (self.corner.1 + to_y + y) * row + self.corner.0 + to_x + x;
                    pixels[at as usize] = ColorU8::from_rgba(r, g, b, 255).premultiply();
                }
            }
        }
    }

    /// Copies a 32 pixel square, counted along the rows of the picture.
    fn tile(&mut self, image: &Image, step: u32) {
        let columns = image.width / 32;
        let from = (step % columns * 32, step / columns * 32);
        self.copy(image, from, (32, 32), (0, 0), 3);
    }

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

/// Every mip level of the sheet as RGBA bytes, largest first.
pub fn draw() -> Vec<u8> {
    let mut sheet = Pixmap::new(WIDTH, HEIGHT).unwrap();
    let mut at = |frame: u32, draw: &dyn Fn(&mut Cell)| {
        let corner = (
            frame % COLUMNS * PITCH + GUTTER,
            frame / COLUMNS * PITCH + GUTTER,
        );
        let scale = CELL as f32 / 64.0;
        let transform =
            Transform::from_row(scale, 0.0, 0.0, scale, corner.0 as f32, corner.1 as f32);
        draw(&mut Cell {
            sheet: &mut sheet,
            corner,
            transform,
        });
    };

    for (color, letter) in (0..).zip(["g", "p", "r", "y"]) {
        for (kind, steps) in (0..).zip(STEPS) {
            let alien = Image::load(&format!("aliens/alien{}_{letter}.png", kind + 1));
            let first = frame::ENEMY + kind * 16 + color * 4;
            for (k, step) in (0..).zip(steps) {
                at(first + k, &|c| c.tile(&alien, step));
            }
            at(frame::CORPSE + kind * 4 + color, &|c| {
                c.tile(&alien, steps[1])
            });
        }
        let splat = Image::load(&format!("aliens/splat_{letter}.png"));
        for (k, step) in (0..).zip(SPLAT_STEPS) {
            at(frame::SPLAT + color * 6 + k, &|c| c.tile(&splat, step));
        }
    }
    let robot = Image::load("robot.png");
    for (i, (x, y)) in (0..).zip(DIRECTIONS) {
        at(frame::PLAYER + i, &|c| {
            c.copy(&robot, (x * 70, y * 85), (70, 80), (14, 16), 1)
        });
    }
    let explosion = Image::load("explosion.png");
    for i in 0..12 {
        at(frame::EXPLOSION + i, &|c| {
            c.copy(&explosion, (i * 96, 0), (96, 96), (0, 0), 1)
        });
    }
    for (i, (name, color)) in (0..).zip([
        ("gun", 0xf2d15c),
        ("mortar", 0xf08a4b),
        ("missile", 0xe0607e),
    ]) {
        let icon = Image::load(&format!("pickups/{name}.png"));
        // In the middle of the crate.
        let to = (48 - icon.width * 2, 53 - icon.height * 2);
        for first in [frame::PICKUP, frame::ICON] {
            at(first + i, &|c| {
                c.fill_outlined(&round_rect(9.0, 12.0, 46.0, 46.0, 8.0, 8.0), color);
                c.copy(&icon, (0, 0), (icon.width, icon.height), to, 4);
            });
        }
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
    at(frame::BULLET, &|c| {
        c.fill(&round_rect(6.0, 24.0, 52.0, 16.0, 8.0, 8.0), 0xf2d15c);
        c.fill(&round_rect(26.0, 27.0, 30.0, 10.0, 5.0, 5.0), 0xfffbe8);
    });
    at(frame::SMOKE, &|c| {
        c.fill(&circle(32.0, 32.0, 27.0), 0x77747c);
        c.fill(&circle(28.0, 27.0, 18.0), 0x98949c);
    });
    at(frame::SPARK, &|c| {
        c.fill(&circle(32.0, 32.0, 26.0), 0xffcf5c)
    });
    at(frame::MARKER, &|c| {
        let arrow = [(54.0, 32.0), (18.0, 12.0), (26.0, 32.0), (18.0, 52.0)];
        c.fill_outlined(&polygon(&arrow), 0xededed);
    });

    mip_chain(sheet)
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

//! Turns the world into a flat list of sprites, ready to copy to the GPU.

use crate::world::{FLASH_TIME, MUZZLE_Z, ParticleKind, Weapon};
use crate::{View, World};
use std::f64::consts::PI;

// The camera looks down at the true isometric angle and never turns. Instead of
// yawing it 45 degrees, the ground tiles are drawn as diamonds: the picture is
// the same, and "right" on screen stays the x axis in the game rules.
/// Sine and cosine of the camera's pitch.
pub const SIN: f64 = 0.5773502691896258;
pub const COS: f64 = 0.816496580927726;

/// How far the player is pulled toward the camera, so nearby crowds can't bury them.
pub const PLAYER_PULL: f64 = 24.0;

/// Cells of the sprite sheet. Order matters to the shader: frames before
/// `CENTERED` stand on their base and tip over around it, the rest spin around
/// their middle. Frames before `NO_SHADOW` cast a shadow.
pub mod frame {
    pub const ENEMY: u32 = 0; // walk cycle, 4 frames
    pub const PLAYER: u32 = 4; // walk cycle, 2 frames
    pub const PICKUP: u32 = 6; // gun, mortar, missile
    pub const CENTERED: u32 = 9;
    pub const CORPSE: u32 = 9;
    pub const SHELL: u32 = 10;
    pub const MISSILE: u32 = 11;
    pub const NO_SHADOW: u32 = 12;
    pub const GUN: u32 = 12;
    pub const BULLET: u32 = 13;
    pub const CHUNK: u32 = 14;
    pub const SMOKE: u32 = 15;
    pub const SPARK: u32 = 16;
    pub const FLASH: u32 = 17;
    pub const MARKER: u32 = 18;
    /// Copies of the pickups for the edge of the screen: centered, no shadow.
    pub const ICON: u32 = 19;
}

/// x, height, y, size, angle, width scale, frame, flash.
/// Flash goes from 1 (white) through 0 (as drawn) down to -1 (black).
pub type Sprite = [f32; 8];

struct List<'a> {
    sprites: &'a mut Vec<Sprite>,
}

impl List<'_> {
    #[inline(always)]
    #[allow(clippy::too_many_arguments)]
    fn add(
        &mut self,
        x: f64,
        z: f64,
        y: f64,
        size: f64,
        angle: f64,
        width: f64,
        frame: u32,
        flash: f64,
    ) {
        self.sprites.push([
            x as f32,
            z as f32,
            y as f32,
            size as f32,
            angle as f32,
            width as f32,
            frame as f32,
            flash as f32,
        ]);
    }

    /// Icon and arrow at the edge of the view, pointing at something outside it.
    fn add_marker(&mut self, view: View, x: f64, y: f64, icon: u32) {
        // Worked out in screen space: right and up from the center of the view.
        let up = y * SIN;
        let half_h = view.half_d * SIN;
        let scale = ((view.half_w - 44.0) / x.abs()).min((half_h - 44.0) / up.abs());
        let angle = up.atan2(x);
        // Moving toward the camera leaves the screen position alone but puts the
        // marker in front of the crowd.
        let near = 1500.0;
        let mut place = |right: f64, above: f64, size: f64, turn: f64, frame: u32| {
            let (z, y) = (above * COS + near * SIN, above * SIN - near * COS);
            self.add(right, z, y, size, turn, 1.0, frame, 0.0);
        };
        place(x * scale, up * scale, 28.0, 0.0, icon);
        let (right, above) = (
            x * scale + angle.cos() * 24.0,
            up * scale + angle.sin() * 24.0,
        );
        place(right, above, 26.0, angle, frame::MARKER);
    }
}

/// Replaces `sprites` with everything in view. Returns how many enemies are on
/// screen. Positions are relative to the player, who is always at the center.
pub fn fill(world: &World, view: View, show_player: bool, sprites: &mut Vec<Sprite>) -> usize {
    sprites.clear();
    // Enough for everything, so adding never has to grow the list.
    sprites.reserve(world.count() + 20_000);
    let mut list = List { sprites };
    let View { half_w, half_d } = view;
    let World { px, py, time, .. } = *world;

    // Enemies
    let radius = world.tuning.enemy.radius;
    let margin_x = 2.0 + radius * 2.0;
    let margin_y = 5.0 + radius * 5.0;
    let mut on_screen = 0;
    let positions = world.enemy_x().iter().zip(world.enemy_y());
    let states = world.enemy_tilt().iter().zip(world.enemy_flash());
    for (((&ex, &ey), (&tilt, &flash)), &seed) in positions.zip(states).zip(world.enemy_seed()) {
        let x = ex as f64 - px;
        let y = ey as f64 - py;
        let (ax, ay) = (x.abs(), y.abs());
        if ax > half_w + margin_x || ay > half_d + margin_y {
            continue;
        }
        if ax <= half_w && ay <= half_d {
            on_screen += 1;
        }
        let seed = seed as f64;
        let facing = if x > 0.0 { -1.0 } else { 1.0 };
        let step = (time * 7.0 + seed * 97.0) as u64 % 4;
        let size = radius * (2.3 + seed * 0.5);
        // Tips backward, away from the player it was walking toward.
        let lean = tilt as f64 * (PI / 2.0) * facing;
        // Slightly different shades keep a packed crowd readable.
        let shade = if flash > 0.0 {
            flash as f64 * 0.7
        } else {
            let t = seed * 7.3;
            -0.3 * (t - (t as i32) as f64)
        };
        list.add(
            x,
            0.0,
            y,
            size,
            lean,
            facing,
            frame::ENEMY + step as u32,
            shade,
        );
    }

    // Thrown enemies: squeezing the width back and forth reads as a spin around
    // the vertical axis, with a slower tumble on top.
    for c in &world.corpses {
        if c.age == 0.0 {
            continue;
        }
        let (age, spin) = (c.age as f64, c.spin as f64);
        list.add(
            c.x as f64 - px,
            c.z as f64 + 11.0,
            c.y as f64 - py,
            23.0,
            spin * age * 0.18,
            (spin * age).cos(),
            frame::CORPSE,
            (0.7 - age * 5.0).max(0.0),
        );
    }

    // Pickups, with a pointer at the edge of the view for ones out of sight
    for p in &world.pickups {
        let x = p.x - px;
        let y = p.y - py;
        if x.abs() <= half_w && y.abs() <= half_d {
            let bob = 3.0 + (p.age * 4.0).sin() * 3.0;
            list.add(
                x,
                bob,
                y,
                26.0,
                0.0,
                1.0,
                frame::PICKUP + p.kind as u32,
                0.0,
            );
        } else {
            list.add_marker(view, x, y, frame::ICON + p.kind as u32);
        }
    }

    // Player, flashing white after a hit
    if show_player {
        let hurt = world.invuln > 0.0 && !world.invincible;
        let flash = if hurt && (world.invuln * 40.0).sin() > 0.0 {
            0.75
        } else {
            0.0
        };
        let facing = if world.aim_x < px { -1.0 } else { 1.0 };
        let step = if world.moving {
            (time * 9.0) as u64 % 2
        } else {
            0
        };
        list.add(
            0.0,
            0.0,
            0.0,
            28.0,
            0.0,
            facing,
            frame::PLAYER + step as u32,
            flash,
        );
        let aim = ((world.aim_y - py) * SIN).atan2(world.aim_x - px);
        // Drawn just behind the body when aiming away from the camera.
        let near = PLAYER_PULL + if aim.sin() > 0.2 { -0.5 } else { 0.5 };
        list.add(
            0.0,
            MUZZLE_Z + near * SIN,
            -near * COS,
            30.0,
            aim,
            1.0,
            frame::GUN,
            0.0,
        );
    }

    // Shots
    let b = &world.bullets;
    for i in 0..b.x.len() {
        let angle = (b.vy[i] as f64 * SIN).atan2(b.vx[i] as f64);
        let (x, y) = (b.x[i] as f64 - px, b.y[i] as f64 - py);
        list.add(x, MUZZLE_Z, y, 13.0, angle, 1.0, frame::BULLET, 0.0);
    }
    for s in &world.shells {
        list.add(
            s.x - px,
            s.z,
            s.y - py,
            15.0,
            s.age * 6.0,
            1.0,
            frame::SHELL,
            0.0,
        );
    }
    for m in &world.missiles {
        let speed = world.tuning.missile.speed;
        let vx = m.heading.cos() * speed;
        let vy = m.heading.sin() * speed * SIN + m.vz * COS;
        list.add(
            m.x - px,
            m.z,
            m.y - py,
            22.0,
            vy.atan2(vx),
            1.0,
            frame::MISSILE,
            0.0,
        );
    }

    // Particles shrink away instead of fading, so nothing needs blending
    for q in &world.particles {
        if q.life <= 0.0 {
            continue;
        }
        let cell = match q.kind {
            ParticleKind::Chunk => frame::CHUNK,
            ParticleKind::Smoke => frame::SMOKE,
            ParticleKind::Spark => frame::SPARK,
        };
        let size = q.size as f64 * (q.life as f64 / q.max_life as f64 * 1.6).min(1.0);
        list.add(
            q.x as f64 - px,
            q.z as f64,
            q.y as f64 - py,
            size,
            0.0,
            1.0,
            cell,
            0.0,
        );
    }

    for f in &world.flashes {
        let t = f.age / FLASH_TIME;
        let size = f.size
            * if t < 0.25 {
                0.6 + t * 1.6
            } else {
                (1.0 - t) * 1.33
            };
        // Pulled toward the camera, so the crowd in front doesn't hide it.
        let (z, y) = (10.0 + 60.0 * SIN, f.y - py - 60.0 * COS);
        let glow = if t < 0.15 { 0.8 } else { 0.0 };
        list.add(f.x - px, z, y, size, 0.0, 1.0, frame::FLASH, glow);
    }

    on_screen
}

/// The pickup icon for a weapon has the same position in both groups of frames.
const _: () = assert!(Weapon::Gun as u32 == 0 && Weapon::Missile as u32 == 2);

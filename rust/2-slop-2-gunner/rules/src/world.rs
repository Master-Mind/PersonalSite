//! All game rules live here, on a flat plane: x is screen right, y is "into"
//! the screen, and z (height) only matters for things in the air.

use crate::grid::{NONE, WrapGrid};
use crate::tuning::{BULLET_RADIUS, Blast, PICKUP_RADIUS, PLAYER_RADIUS, Tuning};
use crate::{MAX_ENEMIES, floor_i32, hypot};
use std::f64::consts::PI;

const MAX_BULLETS: usize = 4096;
const MAX_CORPSES: usize = 6000;
const MAX_PARTICLES: usize = 6000;
const GRAVITY: f64 = 620.0;
/// Height that shots leave the gun at.
pub const MUZZLE_Z: f64 = 10.0;
pub const FLASH_TIME: f64 = 0.5;

/// Kind (0 to 2, slow to fast) and color (0 to 3) of the alien with this seed.
#[inline(always)]
pub fn alien_kind(seed: f64) -> u32 {
    ((seed * 3.0) as u32).min(2)
}
#[inline(always)]
pub fn alien_color(seed: f64) -> u32 {
    (seed * 96.0) as u32 % 4
}

#[derive(Clone, Copy, Debug)]
pub struct View {
    /// Half the visible width and depth of ground, in world units.
    pub half_w: f64,
    pub half_d: f64,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Input {
    /// Movement direction, length 0 to 1.
    pub move_x: f64,
    pub move_y: f64,
    /// Ground point the weapons aim at.
    pub aim_x: f64,
    pub aim_y: f64,
    pub fire: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Weapon {
    Gun,
    Mortar,
    Missile,
}

impl Weapon {
    pub const ALL: [Weapon; 3] = [Weapon::Gun, Weapon::Mortar, Weapon::Missile];

    pub fn name(self) -> &'static str {
        match self {
            Weapon::Gun => "Machine gun",
            Weapon::Mortar => "Mortar",
            Weapon::Missile => "Missile",
        }
    }
}

pub struct Shell {
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
    pub age: f64,
    flight: f64,
    arc: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

pub struct Missile {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vz: f64,
    pub heading: f64,
    age: f64,
}

pub struct Pickup {
    pub x: f64,
    pub y: f64,
    pub kind: Weapon,
    pub age: f64,
}

pub struct Flash {
    pub x: f64,
    pub y: f64,
    pub size: f64,
    pub age: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum ParticleKind {
    #[default]
    Smoke,
    Spark,
    /// Bits of an alien of this color.
    Splat(u8),
}

/// What `World::heard` counts. The weapons come first, in the order of `Weapon`.
#[derive(Clone, Copy)]
pub enum Sound {
    Explosion = 3,
    Hurt,
    Death,
    Pickup,
}
pub const SOUNDS: usize = 7;

/// Small seeded generator (mulberry32), so benchmark runs start out the same way.
pub struct Random(u32);

impl Random {
    pub fn roll(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        (t ^ (t >> 14)) as f64 / 4294967296.0
    }

    /// From a normal distribution with mean 0 and deviation 1.
    fn normal(&mut self) -> f64 {
        let size = (-2.0 * (1.0 - self.roll()).ln()).sqrt();
        size * (self.roll() * PI * 2.0).cos()
    }
}

/// Damage at distance d: flat inside `inner`, then tapering to zero at `outer`.
pub fn blast_damage(blast: &Blast, d: f64) -> f64 {
    if d <= blast.inner {
        blast.damage
    } else if d >= blast.outer {
        0.0
    } else {
        blast.damage * (blast.outer - d) / (blast.outer - blast.inner)
    }
}

/// One array per property: only the ones a loop needs get read.
#[derive(Default)]
pub struct Bullets {
    pub x: Vec<f32>,
    pub y: Vec<f32>,
    pub vx: Vec<f32>,
    pub vy: Vec<f32>,
    life: Vec<f32>,
}

/// A killed enemy, thrown into the air. Only decoration from then on.
#[derive(Clone, Copy, Default)]
pub struct Corpse {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    pub spin: f32,
    pub seed: f32,
    /// 0 marks an empty slot.
    pub age: f32,
}

#[derive(Clone, Copy, Default)]
pub struct Particle {
    pub kind: ParticleKind,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    /// 0 marks an empty slot.
    pub life: f32,
    pub max_life: f32,
    pub size: f32,
}

pub struct World {
    pub tuning: Tuning,
    random: Random,
    grid: WrapGrid,
    pub capacity: usize,

    // Player
    pub px: f64,
    pub py: f64,
    pub hp: f64,
    pub invuln: f64,
    pub invincible: bool,
    pub moving: bool,
    pub aim_x: f64,
    pub aim_y: f64,

    /// Weapon levels. 0 means not found yet.
    pub level: [u32; 3],
    cooldown: [f64; 3],

    // Enemies, one slot per enemy across these arrays. Dead ones are swept out
    // at the end of each step by moving the last enemy into their slot.
    count: usize,
    ex: Vec<f32>,
    ey: Vec<f32>,
    ehp: Vec<f32>,
    /// 0 upright, 1 flat on the ground. Also how much the enemy is slowed.
    etilt: Vec<f32>,
    eflash: Vec<f32>,
    /// Fixed random number per enemy, for speed and animation variety.
    eseed: Vec<f32>,
    deaths: usize,

    pub bullets: Bullets,
    pub shells: Vec<Shell>,
    pub missiles: Vec<Missile>,
    pub pickups: Vec<Pickup>,
    pub flashes: Vec<Flash>,
    /// Fixed-size pools: a new entry replaces the oldest when they are full.
    pub corpses: Vec<Corpse>,
    corpse_slot: usize,
    pub particles: Vec<Particle>,
    particle_slot: usize,

    pickup_timer: f64,
    pickups_spawned: u32,

    pub time: f64,
    pub kills: u32,
    /// How often each `Sound` was due. Whoever plays them resets it.
    pub heard: [u32; SOUNDS],
    pub shake: f64,
}

/// Puts `value` in the pool, over the oldest entry once `max` is reached.
fn pool_insert<T>(pool: &mut Vec<T>, slot: &mut usize, max: usize, value: T) {
    if *slot < pool.len() {
        pool[*slot] = value;
    } else {
        pool.push(value);
    }
    *slot = (*slot + 1) % max;
}

impl World {
    pub fn new(seed: u32, tuning: Tuning) -> Self {
        Self::with_capacity(seed, tuning, MAX_ENEMIES)
    }

    pub fn with_capacity(seed: u32, tuning: Tuning, capacity: usize) -> Self {
        let zeros = || vec![0.0f32; capacity];
        Self {
            random: Random(seed),
            grid: WrapGrid::new(capacity),
            capacity,
            px: 0.0,
            py: 0.0,
            hp: tuning.player.hp,
            invuln: 0.0,
            invincible: false,
            moving: false,
            aim_x: 1.0,
            aim_y: 0.0,
            level: [
                tuning.gun.start_level as u32,
                tuning.mortar.start_level as u32,
                tuning.missile.start_level as u32,
            ],
            cooldown: [0.0; 3],
            count: 0,
            ex: zeros(),
            ey: zeros(),
            ehp: zeros(),
            etilt: zeros(),
            eflash: zeros(),
            eseed: zeros(),
            deaths: 0,
            bullets: Bullets::default(),
            shells: Vec::new(),
            missiles: Vec::new(),
            pickups: Vec::new(),
            flashes: Vec::new(),
            corpses: Vec::new(),
            corpse_slot: 0,
            particles: Vec::new(),
            particle_slot: 0,
            pickup_timer: tuning.pickups.first,
            pickups_spawned: 0,
            time: 0.0,
            kills: 0,
            heard: [0; SOUNDS],
            shake: 0.0,
            tuning,
        }
    }

    pub fn count(&self) -> usize {
        self.count
    }
    pub fn enemy_x(&self) -> &[f32] {
        &self.ex[..self.count]
    }
    pub fn enemy_y(&self) -> &[f32] {
        &self.ey[..self.count]
    }
    pub fn enemy_tilt(&self) -> &[f32] {
        &self.etilt[..self.count]
    }
    pub fn enemy_flash(&self) -> &[f32] {
        &self.eflash[..self.count]
    }
    pub fn enemy_seed(&self) -> &[f32] {
        &self.eseed[..self.count]
    }

    pub fn step(&mut self, dt: f64, input: &Input, view: View) {
        self.time += dt;
        self.aim_x = input.aim_x;
        self.aim_y = input.aim_y;
        self.move_player(dt, input);
        self.move_enemies(dt);
        let spacing = self.tuning.enemy.spacing;
        let (x, y) = (&mut self.ex[..self.count], &mut self.ey[..self.count]);
        self.grid.rebuild(x, y, spacing);
        self.grid.separate(x, y, spacing, 0.4);
        self.fire_weapons(dt, input.fire);
        self.move_bullets(dt);
        self.move_shells(dt);
        self.move_missiles(dt);
        self.update_pickups(dt, view);
        self.move_corpses(dt);
        self.move_particles(dt);
        self.sweep_dead();
        self.shake = (self.shake - dt * 2.5).max(0.0);
    }

    // ---- Player ------------------------------------------------------------

    fn move_player(&mut self, dt: f64, input: &Input) {
        let Input {
            mut move_x,
            mut move_y,
            ..
        } = *input;
        let length = hypot(move_x, move_y);
        if length > 1.0 {
            move_x /= length;
            move_y /= length;
        }
        self.moving = length > 0.05;
        self.px += move_x * self.tuning.player.speed * dt;
        self.py += move_y * self.tuning.player.speed * dt;
        self.invuln = (self.invuln - dt).max(0.0);
    }

    fn hurt_player(&mut self) {
        if self.invuln > 0.0 {
            return;
        }
        self.invuln = self.tuning.player.invuln;
        if self.invincible {
            return;
        }
        self.hp = (self.hp - self.tuning.enemy.touch_damage).max(0.0);
        self.shake = self.shake.max(0.5);
    }

    // ---- Enemies -----------------------------------------------------------

    /// Adds one enemy. Returns false when the arrays are full.
    pub fn spawn_enemy(&mut self, x: f64, y: f64) -> bool {
        if self.count >= self.capacity {
            return false;
        }
        let i = self.count;
        self.count += 1;
        self.ex[i] = x as f32;
        self.ey[i] = y as f32;
        self.etilt[i] = 0.0;
        self.eflash[i] = 0.0;
        self.eseed[i] = self.random.roll() as f32;
        // At least a tenth of the average, since the curve has no lower end.
        let enemy = &self.tuning.enemy;
        let variation = 1.0 + enemy.hp_spread / 100.0 * self.random.normal();
        self.ehp[i] = (enemy.hp * variation.max(0.1)) as f32;
        true
    }

    /// Random ground point just outside the view, up to `depth` further out.
    fn edge_point(&mut self, view: View, depth: f64) -> (f64, f64) {
        let radius = self.tuning.enemy.radius;
        let r = &mut self.random;
        // The extra room at the near edge hides the full height of a sprite.
        let margin = 2.0 + radius * 2.0;
        let w = view.half_w + margin + r.roll() * depth;
        let far = view.half_d + margin + r.roll() * depth;
        let near = view.half_d + 5.0 + radius * 5.0 + r.roll() * depth;
        let t = r.roll() * (4.0 * w + 2.0 * (far + near));
        let (px, py) = (self.px, self.py);
        if t < 2.0 * w {
            return (px - w + t, py + far);
        }
        if t < 4.0 * w {
            return (px - w + (t - 2.0 * w), py - near);
        }
        let side = t - 4.0 * w;
        let tall = far + near;
        if side < tall {
            return (px - w, py - near + side);
        }
        (px + w, py - near + (side - tall))
    }

    pub fn spawn_at_edge(&mut self, view: View, amount: f64) {
        // Big batches get a deeper strip so they don't all land on one line.
        let depth = (20.0 + amount * 0.5).min(500.0);
        for _ in 0..amount as usize {
            let (x, y) = self.edge_point(view, depth);
            if !self.spawn_enemy(x, y) {
                return;
            }
        }
    }

    fn move_enemies(&mut self, dt: f64) {
        let enemy = &self.tuning.enemy;
        let (px, py, count) = (self.px, self.py, self.count);
        let touch = PLAYER_RADIUS + enemy.radius;
        // Stop a little inside touching distance, so contact keeps registering.
        let block = touch - 3.0;
        let recover = dt / enemy.recover;
        let mut touched = false;
        let positions = self.ex[..count].iter_mut().zip(&mut self.ey[..count]);
        let states = self.etilt[..count]
            .iter_mut()
            .zip(&mut self.eflash[..count]);
        for (((x, y), (tilt, flash)), &seed) in positions.zip(states).zip(&self.eseed[..count]) {
            let dx = px - *x as f64;
            let dy = py - *y as f64;
            let mut d = (dx * dx + dy * dy).sqrt();
            if d == 0.0 {
                d = 1.0;
            }
            let lean = *tilt as f64;
            let walk = enemy.speed * (0.8 + 0.4 * seed as f64) * (1.0 - lean) * dt;
            // Negative inside `block`: the player wades through instead of
            // being covered up.
            let f = walk.min(d - block) / d;
            *x = (*x as f64 + dx * f) as f32;
            *y = (*y as f64 + dy * f) as f32;
            touched |= d < touch;
            if lean > 0.0 {
                *tilt = (lean - recover).max(0.0) as f32;
            }
            if *flash > 0.0 {
                *flash = (*flash as f64 - dt * 8.0).max(0.0) as f32;
            }
        }
        if touched {
            self.hurt_player();
        }
    }

    fn sweep_dead(&mut self) {
        if self.deaths == 0 {
            return;
        }
        let mut i = 0;
        while i < self.count {
            if self.ehp[i] > 0.0 {
                i += 1;
                continue;
            }
            self.count -= 1;
            let last = self.count;
            for array in [
                &mut self.ex,
                &mut self.ey,
                &mut self.ehp,
                &mut self.etilt,
                &mut self.eflash,
                &mut self.eseed,
            ] {
                array[i] = array[last];
            }
        }
        self.deaths = 0;
    }

    /// Counts a kill and throws the body in the direction (dx, dy).
    fn kill(&mut self, enemy: usize, dx: f64, dy: f64) {
        self.heard[Sound::Death as usize] += 1;
        self.kills += 1;
        self.deaths += 1;

        let launch = &self.tuning.launch;
        let r = &mut self.random;
        // How far health went below zero, as a share of the average health. The
        // limit keeps extreme settings from throwing bodies up for minutes.
        let overkill = -self.ehp[enemy] as f64 / self.tuning.enemy.hp;
        let scale = overkill.powf(launch.exponent).min(30.0);
        let height = launch.height * scale * (0.6 + r.roll() * 0.8);
        let distance = launch.distance * scale * (0.6 + r.roll() * 0.8);
        let angle = if dx != 0.0 || dy != 0.0 {
            dy.atan2(dx)
        } else {
            r.roll() * PI * 2.0
        };
        let start = 6.0;
        let up = (2.0 * GRAVITY * height).sqrt();
        // Time in the air, so that it lands at the right distance.
        let airtime = (up + (up * up + 2.0 * GRAVITY * start).sqrt()) / GRAVITY;
        let out = distance / airtime;
        let direction = if r.roll() < 0.5 { -1.0 } else { 1.0 };
        let corpse = Corpse {
            x: self.ex[enemy],
            y: self.ey[enemy],
            z: start as f32,
            vx: (angle.cos() * out) as f32,
            vy: (angle.sin() * out) as f32,
            vz: up as f32,
            spin: (direction * (9.0 + r.roll() * 12.0)) as f32,
            seed: self.eseed[enemy],
            age: 1e-3,
        };
        pool_insert(
            &mut self.corpses,
            &mut self.corpse_slot,
            MAX_CORPSES,
            corpse,
        );
    }

    // ---- Weapons -----------------------------------------------------------

    pub fn fire_rate(&self, weapon: Weapon) -> f64 {
        let rate = match weapon {
            Weapon::Gun => self.tuning.gun.rate,
            Weapon::Mortar => self.tuning.mortar.rate,
            Weapon::Missile => self.tuning.missile.rate,
        };
        match self.level[weapon as usize] {
            0 => 0.0,
            level => rate * (1.0 + self.tuning.pickups.rate_bonus * (level as f64 - 1.0)),
        }
    }

    fn fire_weapons(&mut self, dt: f64, firing: bool) {
        for weapon in Weapon::ALL {
            let rate = self.fire_rate(weapon);
            let w = weapon as usize;
            self.cooldown[w] -= dt;
            if !firing || rate == 0.0 {
                self.cooldown[w] = self.cooldown[w].max(0.0);
                continue;
            }
            while self.cooldown[w] <= 0.0 {
                match weapon {
                    Weapon::Gun => self.shoot_bullet(),
                    Weapon::Mortar => self.launch_shell(),
                    Weapon::Missile => self.launch_missile(),
                }
                self.heard[w] += 1;
                self.cooldown[w] += 1.0 / rate;
            }
        }
    }

    fn aim_angle(&self) -> f64 {
        (self.aim_y - self.py).atan2(self.aim_x - self.px)
    }

    fn shoot_bullet(&mut self) {
        if self.bullets.x.len() >= MAX_BULLETS {
            return;
        }
        let gun = &self.tuning.gun;
        let angle = self.aim_angle() + (self.random.roll() - 0.5) * gun.spread;
        let (s, c) = (angle.sin(), angle.cos());
        self.bullets.x.push((self.px + c * 6.0) as f32);
        self.bullets.y.push((self.py + s * 6.0) as f32);
        self.bullets.vx.push((c * gun.speed) as f32);
        self.bullets.vy.push((s * gun.speed) as f32);
        self.bullets.life.push(gun.life as f32);
    }

    fn launch_shell(&mut self) {
        let mortar = &self.tuning.mortar;
        let d = hypot(self.aim_x - self.px, self.aim_y - self.py);
        self.shells.push(Shell {
            x0: self.px,
            y0: self.py,
            x1: self.aim_x,
            y1: self.aim_y,
            age: 0.0,
            flight: mortar.launch_time + d / mortar.speed,
            arc: mortar.arc_base + d * mortar.arc_per_unit,
            x: self.px,
            y: self.py,
            z: MUZZLE_Z,
        });
    }

    fn launch_missile(&mut self) {
        // Leaves off to one side so the curve toward the cursor shows.
        let heading = self.aim_angle() + (self.random.roll() - 0.5) * 1.6;
        self.missiles.push(Missile {
            x: self.px,
            y: self.py,
            z: MUZZLE_Z,
            vz: 0.0,
            heading,
            age: 0.0,
        });
    }

    fn move_bullets(&mut self, dt: f64) {
        let reach = self.tuning.enemy.radius + BULLET_RADIUS;
        for i in (0..self.bullets.x.len()).rev() {
            let b = &self.bullets;
            let (x, y) = (b.x[i] as f64, b.y[i] as f64);
            let nx = x + b.vx[i] as f64 * dt;
            let ny = y + b.vy[i] as f64 * dt;
            let life = (b.life[i] as f64 - dt) as f32;
            let hit = self.first_hit(x, y, nx, ny, reach);
            if let Some(hit) = hit {
                self.ehp[hit] = (self.ehp[hit] as f64 - self.tuning.gun.damage) as f32;
                self.eflash[hit] = 1.0;
                if self.ehp[hit] <= 0.0 {
                    let (vx, vy) = (self.bullets.vx[i] as f64, self.bullets.vy[i] as f64);
                    self.kill(hit, vx, vy);
                } else {
                    self.heard[Sound::Hurt as usize] += 1;
                }
            }
            let b = &mut self.bullets;
            if hit.is_some() || life <= 0.0 {
                for array in [&mut b.x, &mut b.y, &mut b.vx, &mut b.vy, &mut b.life] {
                    array.swap_remove(i);
                }
            } else {
                b.x[i] = nx as f32;
                b.y[i] = ny as f32;
                b.life[i] = life;
            }
        }
    }

    /// First living enemy touched while moving from one point to another.
    /// Checking the whole path stops fast shots from skipping over enemies
    /// between frames.
    pub fn first_hit(&self, x0: f64, y0: f64, x1: f64, y1: f64, r: f64) -> Option<usize> {
        let size = self.grid.size;
        let dx = x1 - x0;
        let dy = y1 - y0;
        let mut a = dx * dx + dy * dy;
        if a == 0.0 {
            a = 1e-9;
        }
        // Enemies can be nudged slightly out of the cell they were filed under.
        let pad = r + self.tuning.enemy.spacing / 2.0;
        let cx0 = floor_i32((x0.min(x1) - pad) / size);
        let cx1 = floor_i32((x0.max(x1) + pad) / size);
        let cy0 = floor_i32((y0.min(y1) - pad) / size);
        let cy1 = floor_i32((y0.max(y1) + pad) / size);
        let mut best = None;
        let mut best_t = f64::INFINITY;
        for cy in cy0..=cy1 {
            for cx in cx0..=cx1 {
                let mut next = self.grid.head[WrapGrid::cell(cx, cy)];
                while next != NONE {
                    let j = next as usize;
                    next = self.grid.next[j];
                    if self.ehp[j] <= 0.0 {
                        continue;
                    }
                    let fx = x0 - self.ex[j] as f64;
                    let fy = y0 - self.ey[j] as f64;
                    let c = fx * fx + fy * fy - r * r;
                    let mut t = 0.0;
                    if c > 0.0 {
                        let b = fx * dx + fy * dy;
                        if b >= 0.0 {
                            continue;
                        }
                        let disc = b * b - a * c;
                        if disc < 0.0 {
                            continue;
                        }
                        t = (-b - disc.sqrt()) / a;
                        if t > 1.0 {
                            continue;
                        }
                    }
                    if t < best_t {
                        best_t = t;
                        best = Some(j);
                    }
                }
            }
        }
        best
    }

    fn move_shells(&mut self, dt: f64) {
        let mut shells = std::mem::take(&mut self.shells);
        shells.retain_mut(|s| {
            s.age += dt;
            let t = (s.age / s.flight).min(1.0);
            s.x = s.x0 + (s.x1 - s.x0) * t;
            s.y = s.y0 + (s.y1 - s.y0) * t;
            s.z = MUZZLE_Z * (1.0 - t) + 4.0 * s.arc * t * (1.0 - t);
            if t < 1.0 {
                return true;
            }
            self.explode(s.x, s.y, self.tuning.mortar.blast);
            false
        });
        self.shells = shells;
    }

    fn move_missiles(&mut self, dt: f64) {
        let mut missiles = std::mem::take(&mut self.missiles);
        missiles.retain_mut(|m| self.fly_missile(m, dt));
        self.missiles = missiles;
    }

    /// Returns false once the missile has exploded.
    fn fly_missile(&mut self, m: &mut Missile, dt: f64) -> bool {
        let tuning = &self.tuning.missile;
        m.age += dt;
        // Steer toward wherever the cursor is now, turning harder with age so a
        // missile can't circle the cursor forever.
        let dx = self.aim_x - m.x;
        let dy = self.aim_y - m.y;
        let d = hypot(dx, dy);
        let turn = dy.atan2(dx) - m.heading;
        let turn = turn.sin().atan2(turn.cos());
        let limit = (tuning.turn + tuning.turn_growth * m.age) * dt;
        m.heading += turn.min(limit).max(-limit);
        let stride = (tuning.speed * dt).min(d);
        let (x0, y0) = (m.x, m.y);
        m.x += m.heading.cos() * stride;
        m.y += m.heading.sin() * stride;

        let climb = ((m.age / tuning.climb_time).min(1.0) * PI / 2.0).sin();
        let expiry = ((tuning.life - m.age) / 0.4).clamp(0.0, 1.0);
        let height = tuning.cruise * climb.min(d / tuning.dive_distance).min(expiry);
        let climbing = m.age < tuning.climb_time;
        let z = if climbing {
            height.max(MUZZLE_Z)
        } else {
            height
        };
        m.vz = if dt > 0.0 { (z - m.z) / dt } else { 0.0 };
        m.z = z;

        let low = m.age > tuning.climb_time && m.z < 16.0;
        let landed = d <= stride + 1.0 && m.age > 0.2;
        let expired = m.age >= tuning.life;
        let blast = tuning.blast;
        if self.random.roll() < dt * 40.0 {
            self.add_particle(
                ParticleKind::Smoke,
                [m.x, m.y, m.z],
                [0.0, 0.0, 8.0],
                0.4,
                9.0,
            );
        }

        let reach = self.tuning.enemy.radius + 4.0;
        let hit = low && self.first_hit(x0, y0, m.x, m.y, reach).is_some();
        if !landed && !hit && !expired {
            return true;
        }
        self.explode(m.x, m.y, blast);
        false
    }

    // ---- Explosions --------------------------------------------------------

    pub fn explode(&mut self, x: f64, y: f64, blast: Blast) {
        let size = self.grid.size;
        let pad = blast.outer + self.tuning.enemy.spacing / 2.0;
        let cx0 = floor_i32((x - pad) / size);
        let cx1 = floor_i32((x + pad) / size);
        let cy0 = floor_i32((y - pad) / size);
        let cy1 = floor_i32((y + pad) / size);
        for cy in cy0..=cy1 {
            for cx in cx0..=cx1 {
                let mut next = self.grid.head[WrapGrid::cell(cx, cy)];
                while next != NONE {
                    let i = next as usize;
                    next = self.grid.next[i];
                    if self.ehp[i] <= 0.0 {
                        continue;
                    }
                    let dx = self.ex[i] as f64 - x;
                    let dy = self.ey[i] as f64 - y;
                    let d = (dx * dx + dy * dy).sqrt();
                    let damage = blast_damage(&blast, d);
                    if damage <= 0.0 {
                        continue;
                    }
                    // Share of current health lost: this is both the slow and the tilt.
                    let share = damage / self.ehp[i] as f64;
                    self.ehp[i] = (self.ehp[i] as f64 - damage) as f32;
                    if self.ehp[i] <= 0.0 {
                        self.kill(i, dx, dy);
                    } else {
                        self.etilt[i] = (self.etilt[i] as f64).max(share) as f32;
                        self.eflash[i] = 1.0;
                    }
                }
            }
        }

        self.heard[Sound::Explosion as usize] += 1;
        self.flashes.push(Flash {
            x,
            y,
            size: blast.inner * 3.0,
            age: 0.0,
        });
        let puffs = 14;
        for k in 0..puffs {
            let angle = k as f64 / puffs as f64 * PI * 2.0 + self.random.roll() * 0.4;
            let speed = blast.outer * (1.2 + self.random.roll() * 0.9);
            let (s, c) = (angle.sin(), angle.cos());
            let rise = 20.0 + self.random.roll() * 50.0;
            let life = 0.45 + self.random.roll() * 0.3;
            let size = 18.0 + self.random.roll() * 14.0;
            self.add_particle(
                ParticleKind::Smoke,
                [x + c * 10.0, y + s * 10.0, 8.0],
                [c * speed, s * speed, rise],
                life,
                size,
            );
        }
        self.sparks(x, y, 10, 220.0);
        self.shake = (self.shake + 0.22).min(1.0);
    }

    fn move_corpses(&mut self, dt: f64) {
        for i in 0..self.corpses.len() {
            let c = &mut self.corpses[i];
            if c.age == 0.0 {
                continue;
            }
            c.age = (c.age as f64 + dt) as f32;
            c.vz = (c.vz as f64 - GRAVITY * dt) as f32;
            c.x = (c.x as f64 + c.vx as f64 * dt) as f32;
            c.y = (c.y as f64 + c.vy as f64 * dt) as f32;
            c.z = (c.z as f64 + c.vz as f64 * dt) as f32;
            if c.z <= 0.0 {
                c.age = 0.0;
                let at = [c.x as f64, c.y as f64, 6.0];
                let seed = c.seed;
                self.splat(at, seed, 26.0);
            }
        }
    }

    // ---- Particles ---------------------------------------------------------

    fn add_particle(
        &mut self,
        kind: ParticleKind,
        [x, y, z]: [f64; 3],
        [vx, vy, vz]: [f64; 3],
        life: f64,
        size: f64,
    ) {
        let particle = Particle {
            kind,
            x: x as f32,
            y: y as f32,
            z: z as f32,
            vx: vx as f32,
            vy: vy as f32,
            vz: vz as f32,
            life: life as f32,
            max_life: life as f32,
            size: size as f32,
        };
        pool_insert(
            &mut self.particles,
            &mut self.particle_slot,
            MAX_PARTICLES,
            particle,
        );
    }

    /// Bits of alien flying apart, in the color of the one with this seed.
    fn splat(&mut self, at: [f64; 3], seed: f32, size: f64) {
        let kind = ParticleKind::Splat(alien_color(seed as f64) as u8);
        self.add_particle(kind, at, [0.0; 3], 0.35, size);
    }

    /// Sparks flying in all directions.
    fn sparks(&mut self, x: f64, y: f64, amount: u32, speed: f64) {
        for _ in 0..amount {
            let angle = self.random.roll() * PI * 2.0;
            let s = speed * (0.4 + self.random.roll() * 0.6);
            let rise = 60.0 + self.random.roll() * 120.0;
            let life = 0.3 + self.random.roll() * 0.25;
            let velocity = [angle.cos() * s, angle.sin() * s, rise];
            self.add_particle(ParticleKind::Spark, [x, y, 10.0], velocity, life, 5.0);
        }
    }

    fn move_particles(&mut self, dt: f64) {
        let drag = (-5.0 * dt).exp();
        for q in &mut self.particles {
            if q.life <= 0.0 {
                continue;
            }
            q.life = (q.life as f64 - dt).max(0.0) as f32;
            q.x = (q.x as f64 + q.vx as f64 * dt) as f32;
            q.y = (q.y as f64 + q.vy as f64 * dt) as f32;
            q.z = (q.z as f64 + q.vz as f64 * dt).max(2.0) as f32;
            if q.kind == ParticleKind::Smoke {
                q.vx = (q.vx as f64 * drag) as f32;
                q.vy = (q.vy as f64 * drag) as f32;
            } else if q.kind == ParticleKind::Spark {
                q.vz = (q.vz as f64 - GRAVITY * dt) as f32;
            }
        }
        self.flashes.retain_mut(|f| {
            f.age += dt;
            f.age < FLASH_TIME
        });
    }

    // ---- Pickups -----------------------------------------------------------

    fn update_pickups(&mut self, dt: f64, view: View) {
        self.pickup_timer -= dt;
        if self.pickup_timer <= 0.0 {
            self.pickup_timer = self.tuning.pickups.every;
            if (self.pickups.len() as f64) < self.tuning.pickups.max {
                let (x, y) = self.edge_point(view, 60.0);
                // The first two unlock the explosives, then it's random.
                let kind = match self.pickups_spawned {
                    0 => Weapon::Mortar,
                    1 => Weapon::Missile,
                    _ => Weapon::ALL[(self.random.roll() * 3.0) as usize],
                };
                self.pickups_spawned += 1;
                self.pickups.push(Pickup {
                    x,
                    y,
                    kind,
                    age: 0.0,
                });
            }
        }

        let reach = PLAYER_RADIUS + PICKUP_RADIUS;
        let far_x = view.half_w * 2.5;
        let far_y = view.half_d * 2.5;
        let mut pickups = std::mem::take(&mut self.pickups);
        pickups.retain_mut(|p| {
            p.age += dt;
            let dx = p.x - self.px;
            let dy = p.y - self.py;
            if dx * dx + dy * dy < reach * reach {
                self.level[p.kind as usize] += 1;
                self.heard[Sound::Pickup as usize] += 1;
                self.sparks(p.x, p.y, 12, 120.0);
                return false;
            }
            // Drop ones left far behind so new ones can appear nearby.
            dx.abs() < far_x && dy.abs() < far_y
        });
        self.pickups = pickups;
    }
}

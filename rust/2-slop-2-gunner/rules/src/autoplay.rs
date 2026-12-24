//! The benchmark's player. A small state machine:
//!   Kite      hold ground and shoot, backing off when enemies get close
//!   Grab      run for a nearby pickup
//!   Breakout  surrounded: push through for a moment, toward a pickup if there
//!             is one, otherwise wherever the crowd is thinnest

use crate::{Input, View, World, floor_i32, hypot, js_round};
use std::f64::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AutoState {
    Kite,
    Grab,
    Breakout,
}

const SECTORS: usize = 16;
const NEAR: f64 = 80.0;
const DODGE: f64 = 150.0;
const FAR: f64 = 260.0;
const THINK_EVERY: f64 = 0.1;
const BINS: usize = 16;

pub struct AutoPlayer {
    pub state: AutoState,
    input: Input,
    think_timer: f64,
    state_timer: f64,
    /// Where the pickup it is running for is.
    target: Option<(f64, f64)>,
    heading: f64,
    // What is in each direction: enemies close by, a danger score that rises
    // steeply with closeness, and enemies in the wider area.
    near: [f32; SECTORS],
    danger: [f32; SECTORS],
    far: [f32; SECTORS],
    bins: [i32; BINS * BINS],
}

impl Default for AutoPlayer {
    fn default() -> Self {
        Self {
            state: AutoState::Kite,
            input: Input {
                move_x: 0.0,
                move_y: 0.0,
                aim_x: 1.0,
                aim_y: 0.0,
                fire: true,
            },
            think_timer: 0.0,
            state_timer: 0.0,
            target: None,
            heading: 0.0,
            near: [0.0; SECTORS],
            danger: [0.0; SECTORS],
            far: [0.0; SECTORS],
            bins: [0; BINS * BINS],
        }
    }
}

impl AutoPlayer {
    pub fn update(&mut self, dt: f64, world: &World, view: View) -> Input {
        self.state_timer -= dt;
        self.think_timer -= dt;
        if self.think_timer <= 0.0 {
            self.think_timer = THINK_EVERY;
            self.look(world, view);
            self.choose_state(world);
        }
        self.steer_player(world);
        self.input
    }

    fn look(&mut self, world: &World, view: View) {
        let (px, py) = (world.px, world.py);
        self.near.fill(0.0);
        self.danger.fill(0.0);
        self.far.fill(0.0);
        self.bins.fill(0);
        for (&ex, &ey) in world.enemy_x().iter().zip(world.enemy_y()) {
            let dx = ex as f64 - px;
            let dy = ey as f64 - py;
            let bx = floor_i32((dx / view.half_w + 1.0) * BINS as f64 / 2.0);
            let by = floor_i32((dy / view.half_d + 1.0) * BINS as f64 / 2.0);
            if bx >= 0 && by >= 0 && bx < BINS as i32 && by < BINS as i32 {
                self.bins[by as usize * BINS + bx as usize] += 1;
            }
            let d2 = dx * dx + dy * dy;
            if d2 > FAR * FAR {
                continue;
            }
            let s = sector_of(dy.atan2(dx));
            self.far[s] += 1.0;
            if d2 < NEAR * NEAR {
                self.near[s] += 1.0;
            }
            if d2 < DODGE * DODGE {
                let closeness = 1.0 - d2.sqrt() / DODGE;
                self.danger[s] = (self.danger[s] as f64 + closeness * closeness) as f32;
            }
        }

        // Aim at the busiest part of the screen.
        let mut best = 0;
        for b in 1..self.bins.len() {
            if self.bins[b] > self.bins[best] {
                best = b;
            }
        }
        if self.bins[best] > 0 {
            let bx = ((best % BINS) as f64 + 0.5) * 2.0 / BINS as f64 - 1.0;
            let by = ((best / BINS) as f64 + 0.5) * 2.0 / BINS as f64 - 1.0;
            self.input.aim_x = px + bx * view.half_w;
            self.input.aim_y = py + by * view.half_d;
        }
    }

    fn choose_state(&mut self, world: &World) {
        if self.state == AutoState::Breakout && self.state_timer > 0.0 {
            return;
        }
        let blocked = self.near.iter().filter(|&&n| n > 0.0).count();
        if blocked as f64 >= SECTORS as f64 * 0.7 {
            self.state = AutoState::Breakout;
            self.state_timer = 0.9;
            self.heading = match nearest_pickup(world, |_| true) {
                Some((x, y)) => (y - world.py).atan2(x - world.px),
                None => angle_of(self.thinnest()),
            };
            return;
        }
        self.target = nearest_pickup(world, |angle| self.near[sector_of(angle)] == 0.0);
        self.state = if self.target.is_some() {
            AutoState::Grab
        } else {
            AutoState::Kite
        };
    }

    fn steer_player(&mut self, world: &World) {
        match (self.state, self.target) {
            (AutoState::Grab, Some((x, y))) => {
                self.heading = self.steer((y - world.py).atan2(x - world.px));
            }
            (AutoState::Kite, _) => {
                let danger: f64 = self.danger.iter().map(|&d| d as f64).sum();
                if danger < 0.1 {
                    self.input.move_x = 0.0;
                    self.input.move_y = 0.0;
                    return;
                }
                self.heading = self.steer(angle_of(self.thinnest()));
            }
            _ => {}
        }
        self.input.move_x = self.heading.cos();
        self.input.move_y = self.heading.sin();
    }

    /// Closest safe direction to the wanted one.
    fn steer(&self, wanted: f64) -> f64 {
        let mut best = wanted;
        let mut best_cost = f64::INFINITY;
        for s in 0..SECTORS {
            let angle = angle_of(s);
            let mut cost = 1.0 - (angle - wanted).cos();
            for (n, weight) in neighbors(s) {
                cost += weight * self.danger[n] as f64 * 2.0;
            }
            if cost < best_cost {
                best_cost = cost;
                best = angle;
            }
        }
        best
    }

    /// Direction with the fewest enemies, counting its neighbors too.
    fn thinnest(&self) -> usize {
        let mut best = 0;
        let mut best_cost = f64::INFINITY;
        for s in 0..SECTORS {
            let mut cost = 0.0;
            for (n, weight) in neighbors(s) {
                cost += weight * (self.danger[n] as f64 * 20.0 + self.far[n] as f64);
            }
            // Slight preference for carrying on the same way, to avoid jitter.
            cost += 1.0 - (angle_of(s) - self.heading).cos();
            if cost < best_cost {
                best_cost = cost;
                best = s;
            }
        }
        best
    }
}

/// The sector and two on either side of it, weighted by closeness.
fn neighbors(sector: usize) -> [(usize, f64); 5] {
    [(14, 1.0), (15, 2.0), (0, 3.0), (1, 2.0), (2, 1.0)]
        .map(|(offset, weight)| ((sector + offset) % SECTORS, weight))
}

fn nearest_pickup(world: &World, reachable: impl Fn(f64) -> bool) -> Option<(f64, f64)> {
    let mut best = None;
    let mut best_d = f64::INFINITY;
    for p in &world.pickups {
        let dx = p.x - world.px;
        let dy = p.y - world.py;
        let d = hypot(dx, dy);
        if d < best_d && reachable(dy.atan2(dx)) {
            best_d = d;
            best = Some((p.x, p.y));
        }
    }
    best
}

fn sector_of(angle: f64) -> usize {
    let turns = js_round(angle / (PI * 2.0) * SECTORS as f64) as i32;
    turns.rem_euclid(SECTORS as i32) as usize
}

fn angle_of(sector: usize) -> f64 {
    sector as f64 / SECTORS as f64 * PI * 2.0
}

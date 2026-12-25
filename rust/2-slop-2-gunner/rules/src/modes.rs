//! Waves and the benchmark: the two things that decide when enemies appear.

use crate::tuning::FrameRate;
use crate::{MAX_ENEMIES, Tuning, View, World, js_round};
use std::collections::VecDeque;

/// Enemies in a wave, counting from 1.
pub fn wave_size(tuning: &Tuning, wave: u32) -> f64 {
    let w = &tuning.waves;
    js_round(w.first * w.growth.powf(wave as f64 - 1.0)).min(MAX_ENEMIES as f64)
}

/// Timed waves. The next one starts on schedule even if enemies are left.
#[derive(Default)]
pub struct Waves {
    pub wave: u32,
    timer: f64,
    queued: f64,
    per_second: f64,
    carry: f64,
}

impl Waves {
    pub fn update(&mut self, dt: f64, world: &mut World, view: View) {
        let tuning = &world.tuning.waves;
        self.timer -= dt;
        // Nothing left to fight: don't make the player wait out the clock.
        if self.wave > 0 && self.queued == 0.0 && world.count() == 0 {
            self.timer = self.timer.min(tuning.clear_delay);
        }
        if self.timer <= 0.0 {
            self.wave += 1;
            self.timer = tuning.seconds;
            self.queued += wave_size(&world.tuning, self.wave);
            self.per_second = self.queued / (tuning.seconds * tuning.spawn_share);
        }
        if self.queued > 0.0 {
            self.carry += self.per_second * dt;
            let amount = self.queued.min(self.carry.floor());
            self.carry -= amount;
            self.queued -= amount;
            world.spawn_at_edge(view, amount);
        }
    }
}

/// Average frame rate over the last second.
#[derive(Default)]
pub struct FpsMeter {
    stamps: VecDeque<f64>,
}

impl FpsMeter {
    pub fn reset(&mut self) {
        self.stamps.clear();
    }

    /// Records a frame at `now` (ms). Returns `None` until a full second is known.
    pub fn frame(&mut self, now: f64) -> Option<f64> {
        self.stamps.push_back(now);
        // Keep one stamp at or beyond a second ago as the start of the window.
        while self.stamps.len() > 2 && now - self.stamps[1] >= 1000.0 {
            self.stamps.pop_front();
        }
        let span = now - self.stamps[0];
        (span >= 1000.0).then(|| (self.stamps.len() - 1) as f64 * 1000.0 / span)
    }
}

/// Seconds the frame rate has to stay too low before the game is over.
const FRAME_RATE_GRACE: f64 = 1.5;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Speed {
    Fine,
    Low,
    Failed,
}

/// Ends a game that has become too slow, and warns before it does.
#[derive(Default)]
pub struct FrameRateLimit {
    too_low_since: Option<f64>,
}

impl FrameRateLimit {
    pub fn reset(&mut self) {
        self.too_low_since = None;
    }

    /// `now` is in milliseconds.
    pub fn update(&mut self, now: f64, fps: Option<f64>, limits: &FrameRate) -> Speed {
        // Rounded, so it matches the number on screen.
        let rate = fps.map_or(f64::INFINITY, js_round);
        if rate >= limits.fail {
            self.too_low_since = None;
        } else {
            // A single hiccup lowers the average for a second. Wait that out.
            let since = *self.too_low_since.get_or_insert(now);
            if now - since >= FRAME_RATE_GRACE * 1000.0 {
                return Speed::Failed;
            }
        }
        if rate < limits.warn.max(limits.fail) {
            Speed::Low
        } else {
            Speed::Fine
        }
    }
}

pub const BENCHMARK_START: f64 = 500.0;
/// The target count grows by this fraction every second.
pub const BENCHMARK_GROWTH: f64 = 0.12;
pub const BENCHMARK_MIN_GROWTH: f64 = 150.0;
pub const BENCHMARK_MIN_FPS: f64 = 30.0;
/// Seconds ignored at the start while shaders compile.
pub const BENCHMARK_WARMUP: f64 = 2.0;

#[derive(Clone, Copy, Debug)]
pub struct BenchmarkResult {
    pub total: usize,
    pub on_screen: usize,
    /// True when the enemy limit was reached before the frame rate dropped.
    pub full: bool,
}

/// Keeps adding enemies until the average frame rate falls below the limit.
pub struct Benchmark {
    peak_total: usize,
    peak_on_screen: usize,
    target: f64,
    elapsed: f64,
}

impl Default for Benchmark {
    fn default() -> Self {
        Self {
            peak_total: 0,
            peak_on_screen: 0,
            target: BENCHMARK_START,
            elapsed: 0.0,
        }
    }
}

impl Benchmark {
    pub fn update(
        &mut self,
        dt: f64,
        fps: Option<f64>,
        world: &mut World,
        view: View,
        on_screen: usize,
    ) -> Option<BenchmarkResult> {
        self.elapsed += dt;
        if let Some(fps) = fps.filter(|_| self.elapsed > BENCHMARK_WARMUP) {
            // A 60 Hz screen that falls to every second refresh really runs at
            // 29.97, so compare the rounded rate or it would stop with half the
            // frame time unused.
            if js_round(fps) < BENCHMARK_MIN_FPS {
                return Some(self.result(false));
            }
            self.peak_total = self.peak_total.max(world.count());
            self.peak_on_screen = self.peak_on_screen.max(on_screen);
            if world.count() >= world.capacity {
                return Some(self.result(true));
            }
        }
        self.target += (self.target * BENCHMARK_GROWTH).max(BENCHMARK_MIN_GROWTH) * dt;
        // Tops up kills as well, so the count only ever climbs.
        let missing = self.target.floor() - world.count() as f64;
        if missing > 0.0 {
            world.spawn_at_edge(view, missing);
        }
        None
    }

    fn result(&self, full: bool) -> BenchmarkResult {
        BenchmarkResult {
            total: self.peak_total,
            on_screen: self.peak_on_screen,
            full,
        }
    }
}

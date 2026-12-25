//! The rules of 2 Slop 2 Gunner: a line-by-line port of the TypeScript version
//! in `src/demos/2-slop-2-gunner`. Same grid, same bot, same random numbers and
//! same settings file, so benchmarks compare the languages and not the games.
//!
//! Like there, arithmetic is done in `f64` and positions are stored as `f32`.
//! With the same math library underneath, both versions play out identically
//! (see `bench/compare.mjs`).

pub mod autoplay;
pub mod grid;
pub mod modes;
pub mod sprites;
pub mod tuning;
pub mod world;

pub use autoplay::AutoPlayer;
pub use modes::{Benchmark, BenchmarkResult, FpsMeter, FrameRateLimit, Speed, Waves};
pub use tuning::Tuning;
pub use world::{Input, View, World};

pub const MAX_ENEMIES: usize = 1 << 18;

/// `floor` straight to an integer. The usual `f64::floor` is a slow library
/// call on x86-64 unless the build targets a newer CPU.
#[inline(always)]
pub(crate) fn floor_i32(v: f64) -> i32 {
    let i = v as i32;
    i - (v < i as f64) as i32
}

/// Rounds halves up, like JavaScript's `Math.round`.
#[inline(always)]
pub(crate) fn js_round(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// Length of (x, y). `bench/compare.mjs` lends this one to JavaScript too.
pub(crate) fn hypot(x: f64, y: f64) -> f64 {
    x.hypot(y)
}

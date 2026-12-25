//! One benchmark run, stepped from outside. `compare.mjs` drives this from
//! JavaScript when it is built as WebAssembly, and `main.rs` when it is native.

use slop_rules::sprites::{Sprite, fill};
use slop_rules::{AutoPlayer, Benchmark, Tuning, View, Waves, World};

/// The same view as the game page on a desktop: 920 x 690.
const VIEW: View = View {
    half_w: 460.0,
    half_d: 345.0 / 0.57735,
};

enum Mode {
    Waves(Waves),
    Benchmark(Benchmark),
}

pub struct Run {
    pub world: World,
    bot: AutoPlayer,
    mode: Mode,
    sprites: Vec<Sprite>,
    on_screen: usize,
}

impl Run {
    pub fn benchmark() -> Self {
        let mut run = Self::new(1, Mode::Benchmark(Benchmark::default()));
        run.world.invincible = true;
        run
    }

    pub fn waves(seed: u32) -> Self {
        Self::new(seed, Mode::Waves(Waves::default()))
    }

    fn new(seed: u32, mode: Mode) -> Self {
        Self {
            world: World::new(seed, Tuning::default()),
            bot: AutoPlayer::default(),
            mode,
            sprites: Vec::new(),
            on_screen: 0,
        }
    }

    /// Everything the game does each frame except drawing.
    pub fn step(&mut self, dt: f64) {
        let input = self.bot.update(dt, &self.world, VIEW);
        match &mut self.mode {
            Mode::Waves(waves) => waves.update(dt, &mut self.world, VIEW),
            Mode::Benchmark(bench) => {
                bench.update(dt, None, &mut self.world, VIEW, self.on_screen);
            }
        }
        self.world.step(dt, &input, VIEW);
    }

    /// Builds the sprite list.
    pub fn fill(&mut self) {
        self.on_screen = fill(&self.world, VIEW, true, &mut self.sprites);
    }

    pub fn sprites(&self) -> &[Sprite] {
        &self.sprites
    }

    pub fn on_screen(&self) -> usize {
        self.on_screen
    }
}

// ---- WebAssembly interface -------------------------------------------------

/// # Safety
/// `run` must come from `run_benchmark` or `run_waves`, here and below.
#[unsafe(no_mangle)]
pub extern "C" fn run_benchmark() -> *mut Run {
    Box::into_raw(Box::new(Run::benchmark()))
}
#[unsafe(no_mangle)]
pub extern "C" fn run_waves(seed: u32) -> *mut Run {
    Box::into_raw(Box::new(Run::waves(seed)))
}
/// # Safety
/// `run` can't be used after this.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn run_free(run: *mut Run) {
    drop(unsafe { Box::from_raw(run) });
}
macro_rules! export {
    ($($name:ident($run:ident $(, $arg:ident: $type:ty)*) $(-> $out:ty)? $body:block)*) => {$(
        #[allow(clippy::missing_safety_doc)]
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn $name(run: *mut Run $(, $arg: $type)*) $(-> $out)? {
            let $run = unsafe { &mut *run };
            $body
        }
    )*};
}
export! {
    run_step(run, dt: f64) { run.step(dt) }
    run_fill(run) { run.fill() }
    run_count(run) -> u32 { run.world.count() as u32 }
    run_on_screen(run) -> u32 { run.on_screen() as u32 }
    run_kills(run) -> u32 { run.world.kills }
    run_hp(run) -> f64 { run.world.hp }
    run_px(run) -> f64 { run.world.px }
    run_py(run) -> f64 { run.world.py }
    run_level(run, weapon: u32) -> u32 { run.world.level[weapon as usize] }
    run_heard(run, sound: u32) -> u32 { run.world.heard[sound as usize] }
    run_enemy_x(run) -> *const f32 { run.world.enemy_x().as_ptr() }
    run_sprites(run) -> *const Sprite { run.sprites().as_ptr() }
    run_sprite_count(run) -> u32 { run.sprites().len() as u32 }
}

// The math library this was compiled with. `compare.mjs` lends it to the
// JavaScript version to check that both then play out identically: sine and
// friends may differ in the last digit between implementations.
macro_rules! math {
    ($($name:ident($($arg:ident),*) = $value:expr;)*) => {$(
        #[unsafe(no_mangle)]
        pub extern "C" fn $name($($arg: f64),*) -> f64 { $value }
    )*};
}
math! {
    math_sin(x) = x.sin();
    math_cos(x) = x.cos();
    math_exp(x) = x.exp();
    math_log(x) = x.ln();
    math_pow(x, y) = x.powf(y);
    math_atan2(y, x) = y.atan2(x);
    math_hypot(x, y) = x.hypot(y);
}

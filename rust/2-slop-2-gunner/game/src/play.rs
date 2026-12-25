//! Game flow: menus, input, and moving the world forward each frame.
//! The counterpart of `game.ts` in the TypeScript version.

use crate::{
    draw::{FrameUniform, Picture},
    outside::{Outside, Report},
    timing::{FrameTimer, ms_since},
};
use bevy::{input::touch::Touches, platform::time::Instant, prelude::*, window::PrimaryWindow};
use slop_rules::{
    AutoPlayer, Benchmark, BenchmarkResult, FpsMeter, FrameRateLimit, Input, Speed, Tuning, View,
    Waves, World,
    modes::BENCHMARK_MIN_FPS,
    sprites::{COS, PLAYER_PULL, SIN, fill},
    world::{MUZZLE_Z, Weapon},
};
use std::f64::consts::FRAC_1_SQRT_2;

/// Narrower windows zoom out to fit at least this many world units across.
const MIN_VIEW_WIDTH: f64 = 640.0;
const TILE: f64 = 56.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mode {
    Waves,
    Benchmark,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Screen {
    Menu,
    Playing,
    Paused,
    Over,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    Start(Mode),
    Resume,
    Menu,
}

/// A title, some lines of text and buttons, shown over the game.
#[derive(Clone, Default)]
pub struct Overlay {
    pub title: String,
    pub lines: Vec<String>,
    pub buttons: Vec<(&'static str, Action)>,
}

/// What the HUD shows. It only redraws the parts that changed.
#[derive(Resource, Default, Clone)]
pub struct Hud {
    pub overlay: Option<Overlay>,
    /// `None` hides the line and the health bar.
    pub status: Option<String>,
    pub warning: String,
    pub weapons: String,
    pub health: Option<f32>,
}

#[derive(Resource)]
pub struct Game {
    tuning: Tuning,
    /// Settings differ from the checked-in ones.
    changed: bool,
    /// They did at some point in this run.
    tuned: bool,
    screen: Screen,
    mode: Mode,
    world: World,
    waves: Waves,
    bench: Benchmark,
    bot: AutoPlayer,
    meter: FpsMeter,
    limit: FrameRateLimit,
    slow: bool,
    fps: Option<f64>,
    rules_ms: f64,
    last_frame: Instant,
    clock: Instant,
    hud_timer: f64,
    on_screen: usize,
    view: View,
    units_per_px: f64,
    size: Vec2,
    pixels: UVec2,
    /// Last mouse or finger position, in window coordinates.
    pointer: Vec2,
    touch: bool,
    /// A finger or button that was already down when play started belongs to
    /// the menu, and does nothing until it is let go.
    ignore_held: bool,
}

/// Runs before the HUD, which shows the result.
#[derive(SystemSet, Clone, Debug, PartialEq, Eq, Hash)]
pub struct PlaySet;

pub struct PlayPlugin {
    pub start: Option<Mode>,
}

impl Plugin for PlayPlugin {
    fn build(&self, app: &mut App) {
        let now = Instant::now();
        let mut game = Game {
            tuning: Tuning::default(),
            changed: false,
            tuned: false,
            screen: Screen::Menu,
            mode: Mode::Waves,
            world: World::with_capacity(1, Tuning::default(), 1),
            waves: Waves::default(),
            bench: Benchmark::default(),
            bot: AutoPlayer::default(),
            meter: FpsMeter::default(),
            limit: FrameRateLimit::default(),
            slow: false,
            fps: None,
            rules_ms: 0.0,
            last_frame: now,
            clock: now,
            hud_timer: 0.0,
            on_screen: 0,
            view: View {
                half_w: 400.0,
                half_d: 300.0 / SIN,
            },
            units_per_px: 1.0,
            size: Vec2::ZERO,
            pixels: UVec2::ZERO,
            pointer: Vec2::ZERO,
            touch: false,
            ignore_held: false,
        };
        let mut hud = Hud::default();
        game.show_menu(&mut hud, crate::outside::best_wave());
        if let Some(mode) = self.start {
            game.start(mode, &mut hud);
        }
        app.insert_resource(game)
            .insert_resource(hud)
            .add_systems(Update, (resize, controls, frame).chain().in_set(PlaySet));
    }
}

/// 12345 as "12,345".
fn whole(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

impl Game {
    pub fn act(&mut self, action: Action, hud: &mut Hud) {
        match action {
            Action::Start(mode) => self.start(mode, hud),
            Action::Resume => self.resume(hud),
            Action::Menu => self.show_menu(hud, crate::outside::best_wave()),
        }
    }

    fn show_menu(&mut self, hud: &mut Hud, best: u32) {
        self.screen = Screen::Menu;
        self.world = World::with_capacity(1, self.tuning.clone(), 1);
        let mut lines = vec![
            "WASD or arrows to move, hold left mouse to shoot, P to pause.".to_string(),
            "On a touch screen, drag to move. You shoot the nearest slop on your own.".to_string(),
        ];
        if best > 0 {
            lines.push(format!("Best: wave {best}"));
        }
        *hud = Hud {
            overlay: Some(Overlay {
                title: "2 Slop 2 Gunner".into(),
                lines,
                buttons: vec![
                    ("Play", Action::Start(Mode::Waves)),
                    ("Benchmark", Action::Start(Mode::Benchmark)),
                ],
            }),
            ..default()
        };
    }

    fn start(&mut self, mode: Mode, hud: &mut Hud) {
        self.mode = mode;
        // Benchmarks share a seed so runs are comparable.
        let seed = match mode {
            Mode::Benchmark => 1,
            Mode::Waves => (self.clock.elapsed().as_nanos() as u32) >> 1,
        };
        self.world = World::new(seed, self.tuning.clone());
        self.world.invincible = mode == Mode::Benchmark;
        self.waves = Waves::default();
        self.bench = Benchmark::default();
        self.bot = AutoPlayer::default();
        self.tuned = self.changed;
        self.screen = Screen::Playing;
        self.ignore_held = true;
        hud.overlay = None;
        self.reset_clock();
    }

    fn reset_clock(&mut self) {
        self.meter.reset();
        self.limit.reset();
        self.slow = false;
        self.fps = None;
        self.hud_timer = 0.0;
        self.last_frame = Instant::now();
    }

    fn pause(&mut self, hud: &mut Hud) {
        if self.screen != Screen::Playing {
            return;
        }
        self.screen = Screen::Paused;
        hud.overlay = Some(Overlay {
            title: "Paused".into(),
            lines: vec![],
            buttons: vec![("Resume", Action::Resume), ("Menu", Action::Menu)],
        });
    }

    fn resume(&mut self, hud: &mut Hud) {
        if self.screen != Screen::Paused {
            return;
        }
        self.screen = Screen::Playing;
        self.ignore_held = true;
        hud.overlay = None;
        self.reset_clock();
    }

    fn game_over(&mut self, too_slow: bool, hud: &mut Hud) {
        self.screen = Screen::Over;
        let wave = self.waves.wave;
        let last_line = if self.tuned {
            "Changed settings, so this doesn't count as a best.".into()
        } else {
            let best = crate::outside::best_wave().max(wave);
            crate::outside::save_best_wave(best);
            format!("Best: wave {best}")
        };
        let mut lines = vec![
            format!("Wave {wave}, {} kills", whole(self.world.kills as usize)),
            last_line,
        ];
        let mut title = "Slopped";
        if too_slow {
            title = "Too much slop";
            let limit = self.tuning.frame_rate.fail;
            lines.insert(0, format!("The frame rate dropped below {limit} FPS."));
        }
        hud.overlay = Some(Overlay {
            title: title.into(),
            lines,
            buttons: vec![
                ("Play again", Action::Start(Mode::Waves)),
                ("Menu", Action::Menu),
            ],
        });
    }

    fn benchmark_done(&mut self, result: BenchmarkResult, drawing_ms: f64, hud: &mut Hud) {
        self.screen = Screen::Over;
        let fps = self.fps.unwrap_or(0.0).round();
        let mut lines = vec![
            if result.full {
                format!("That is the limit, and it was still running at {fps} FPS.")
            } else {
                format!("Most at once before dropping below {BENCHMARK_MIN_FPS} FPS.")
            },
            format!("{} of them on screen at the peak", whole(result.on_screen)),
            format!(
                "Last frames: {:.1} ms game logic, {drawing_ms:.1} ms engine and drawing",
                self.rules_ms
            ),
            format!("{} x {} pixels", self.pixels.x, self.pixels.y),
        ];
        if self.tuned {
            lines.push("Run with changed settings".into());
        }
        crate::outside::report(&Report {
            total: result.total,
            on_screen: result.on_screen,
            full: result.full,
            rules_ms: self.rules_ms,
            drawing_ms,
            width: self.pixels.x,
            height: self.pixels.y,
            tuned: self.tuned,
        });
        let mut title = format!("{} enemies", whole(result.total));
        if result.total == 0 {
            title = "Too slow".into();
            lines[0] = format!("This device never reached {BENCHMARK_MIN_FPS} FPS.");
            lines.remove(1);
        }
        hud.overlay = Some(Overlay {
            title,
            lines,
            buttons: vec![
                ("Run again", Action::Start(Mode::Benchmark)),
                ("Menu", Action::Menu),
            ],
        });
    }

    /// Ground offset from the player for a point in the window. Aims at muzzle
    /// height, so shots pass under the cursor rather than below it.
    fn to_ground(&self, p: Vec2) -> (f64, f64) {
        let right = (p.x - self.size.x / 2.0) as f64 * self.units_per_px;
        let up = (self.size.y / 2.0 - p.y) as f64 * self.units_per_px;
        (right, (up - MUZZLE_Z * COS) / SIN)
    }

    /// Offset from the player to the nearest enemy on screen.
    fn nearest_enemy(&self) -> Option<(f64, f64)> {
        let world = &self.world;
        let mut best = None;
        let mut best_d = f64::INFINITY;
        for (&x, &y) in world.enemy_x().iter().zip(world.enemy_y()) {
            let (dx, dy) = (x as f64 - world.px, y as f64 - world.py);
            let d = dx * dx + dy * dy;
            if d < best_d && dx.abs() <= self.view.half_w && dy.abs() <= self.view.half_d {
                best_d = d;
                best = Some((dx, dy));
            }
        }
        best
    }

    fn update_hud(&self, hud: &mut Hud) {
        let rate = self
            .fps
            .map_or("-".into(), |fps| (fps.round() as u32).to_string());
        let enemies = whole(self.world.count());
        hud.status = Some(match self.mode {
            Mode::Benchmark => {
                format!(
                    "{rate} FPS   {enemies} enemies   {} on screen",
                    whole(self.on_screen)
                )
            }
            Mode::Waves => {
                let kills = whole(self.world.kills as usize);
                format!(
                    "Wave {}   {enemies} enemies   {kills} kills   {rate} FPS",
                    self.waves.wave
                )
            }
        });
        let share = (self.world.hp / self.tuning.player.hp).min(1.0) as f32;
        hud.warning = String::new();
        if self.slow {
            hud.warning.push_str("Low frame rate.");
            let limit = self.tuning.frame_rate.fail;
            if limit > 0.0 {
                hud.warning += &format!(" Game over below {limit} FPS.");
            }
        }
        hud.health = (self.mode == Mode::Waves).then_some(share);
        hud.weapons = Weapon::ALL
            .into_iter()
            .filter(|&w| self.world.level[w as usize] > 0)
            .map(|w| format!("{} {}", w.name(), self.world.level[w as usize]))
            .collect::<Vec<_>>()
            .join("   ");
    }
}

fn resize(mut game: ResMut<Game>, window: Single<&Window, With<PrimaryWindow>>) {
    let pixels = window.physical_size();
    let size = window.size();
    if (pixels, size) == (game.pixels, game.size) || pixels.x == 0 || pixels.y == 0 {
        return;
    }
    game.pixels = pixels;
    game.size = size;
    game.units_per_px = (MIN_VIEW_WIDTH / size.x as f64).max(1.0);
    game.view = View {
        half_w: size.x as f64 / 2.0 * game.units_per_px,
        half_d: size.y as f64 / 2.0 * game.units_per_px / SIN,
    };
    game.reset_clock();
}

/// Everything that can pause, resume or change the settings.
fn controls(
    mut game: ResMut<Game>,
    mut hud: ResMut<Hud>,
    keys: Res<ButtonInput<KeyCode>>,
    mut focused: MessageReader<bevy::window::WindowFocused>,
) {
    if keys.just_pressed(KeyCode::KeyP) || keys.just_pressed(KeyCode::Escape) {
        match game.screen {
            Screen::Playing => game.pause(&mut hud),
            Screen::Paused => game.resume(&mut hud),
            _ => {}
        }
    }
    if focused.read().any(|f| !f.focused) && game.mode == Mode::Waves {
        game.pause(&mut hud);
    }
    for message in crate::outside::messages() {
        match message {
            Outside::Tuning { tuning, changed } => {
                game.tuning = tuning.clone();
                game.world.tuning = tuning;
                game.changed = changed;
                game.tuned |= changed;
            }
            Outside::Pause if game.mode == Mode::Waves => game.pause(&mut hud),
            Outside::Pause => {}
            Outside::Hidden => game.pause(&mut hud),
        }
    }
}

fn read_input(
    game: &mut Game,
    window: &Window,
    keys: &ButtonInput<KeyCode>,
    mouse: &ButtonInput<MouseButton>,
    touches: &Touches,
) -> Input {
    let finger = touches.iter().next().map(|t| t.position());
    let clicking = mouse.pressed(MouseButton::Left);
    if finger.is_none() && !clicking {
        game.ignore_held = false;
    }
    if let Some(position) = finger {
        game.touch = true;
        game.pointer = position;
    } else if let Some(position) = window.cursor_position() {
        if position != game.pointer {
            game.touch = false;
        }
        if !game.touch {
            game.pointer = position;
        }
    }

    let axis = |back: [KeyCode; 2], forward: [KeyCode; 2]| {
        keys.any_pressed(forward) as i32 as f64 - keys.any_pressed(back) as i32 as f64
    };
    let mut x = axis(
        [KeyCode::KeyA, KeyCode::ArrowLeft],
        [KeyCode::KeyD, KeyCode::ArrowRight],
    );
    let mut y = axis(
        [KeyCode::KeyS, KeyCode::ArrowDown],
        [KeyCode::KeyW, KeyCode::ArrowUp],
    );
    let mut aim = game.to_ground(game.pointer);
    let mut fire = clicking && !game.ignore_held;
    if game.touch {
        if finger.is_some() && !game.ignore_held {
            // Walk toward the finger, slower when it is close to the player.
            let d = aim.0.hypot(aim.1);
            let pull = if d < 14.0 { 0.0 } else { (d / 90.0).min(1.0) };
            x = aim.0 / d.max(1.0) * pull;
            y = aim.1 / d.max(1.0) * pull;
        }
        let target = game.nearest_enemy();
        fire = target.is_some();
        aim = target.unwrap_or(aim);
    }
    Input {
        move_x: x,
        move_y: y,
        aim_x: game.world.px + aim.0,
        aim_y: game.world.py + aim.1,
        fire,
    }
}

#[allow(clippy::too_many_arguments)]
fn frame(
    mut game: ResMut<Game>,
    mut hud: ResMut<Hud>,
    mut picture: ResMut<Picture>,
    mut timer: ResMut<FrameTimer>,
    window: Single<&Window, With<PrimaryWindow>>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    touches: Res<Touches>,
) {
    let game = &mut *game;
    let now = Instant::now();
    // Below 20 FPS the game slows down rather than taking huge steps.
    let dt = (now - game.last_frame).as_secs_f64().min(0.05);
    game.last_frame = now;
    let view = game.view;

    if game.screen == Screen::Playing {
        let clock = (now - game.clock).as_secs_f64() * 1e3;
        game.fps = game.meter.frame(clock);
        let input = match game.mode {
            Mode::Benchmark => game.bot.update(dt, &game.world, view),
            Mode::Waves => read_input(game, &window, &keys, &mouse, &touches),
        };
        match game.mode {
            Mode::Benchmark => {
                let done = game
                    .bench
                    .update(dt, game.fps, &mut game.world, view, game.on_screen);
                if let Some(result) = done {
                    game.benchmark_done(result, timer.drawing_ms, &mut hud);
                }
            }
            Mode::Waves => game.waves.update(dt, &mut game.world, view),
        }
        if game.screen == Screen::Playing {
            game.world.step(dt, &input, view);
            // Benchmarks stay silent, so sound can't affect the result.
            let heard = std::mem::take(&mut game.world.heard);
            if game.mode == Mode::Waves && heard.iter().any(|&n| n > 0) {
                crate::outside::play_sounds(&heard);
            }
            let ms = ms_since(now);
            timer.rules_ms = ms;
            game.rules_ms += (ms - game.rules_ms) * 0.1;
            let speed = match game.mode {
                Mode::Benchmark => Speed::Fine,
                Mode::Waves => game.limit.update(clock, game.fps, &game.tuning.frame_rate),
            };
            game.slow = speed == Speed::Low;
            if game.world.hp <= 0.0 {
                game.game_over(false, &mut hud);
            } else if speed == Speed::Failed {
                game.game_over(true, &mut hud);
            }
        }
        game.hud_timer -= dt;
        if game.hud_timer <= 0.0 {
            game.hud_timer = 0.1;
            game.update_hud(&mut hud);
        }
    }

    let show_player = game.screen != Screen::Menu;
    game.on_screen = fill(&game.world, view, show_player, &mut picture.sprites);

    // Shaking moves the picture, not the aim.
    let world = &game.world;
    let calm = crate::outside::reduced_motion();
    let shake = if calm {
        0.0
    } else {
        world.shake * world.shake * 9.0
    };
    let sx = (world.time * 71.0).sin() * shake;
    let sy = (world.time * 83.0).cos() * shake;
    // Wrap the ground pattern so its numbers stay small far from the start.
    let period = TILE * 256.0;
    let (px, py) = (world.px + sx, world.py + sy);
    picture.frame = FrameUniform {
        half_view: [view.half_w as f32, view.half_d as f32],
        ground_offset: [
            ((px + py) * FRAC_1_SQRT_2 % period) as f32,
            ((py - px) * FRAC_1_SQRT_2 % period) as f32,
        ],
        shake: [sx as f32, sy as f32],
        line_width: game.units_per_px as f32,
        player_pull: PLAYER_PULL as f32,
    };
}

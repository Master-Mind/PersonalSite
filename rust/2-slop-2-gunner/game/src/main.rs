//! 2 Slop 2 Gunner on Bevy, for desktop and the web.

mod draw;
mod hud;
mod outside;
mod play;
mod sheet;
mod timing;

use bevy::{
    prelude::*,
    window::{MonitorSelection, PrimaryWindow, WindowMode, WindowResolution},
};
use play::Mode;

fn main() {
    let options = Options::read();
    let window = Window {
        title: "2 Slop 2 Gunner".into(),
        resolution: WindowResolution::new(options.size.0, options.size.1),
        mode: if options.fullscreen {
            WindowMode::BorderlessFullscreen(MonitorSelection::Current)
        } else {
            WindowMode::Windowed
        },
        canvas: Some("#game".into()),
        fit_canvas_to_parent: true,
        ..default()
    };
    App::new()
        .insert_resource(ClearColor(Color::srgb(0.067, 0.067, 0.078)))
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(window),
            ..default()
        }))
        .add_plugins((
            draw::DrawPlugin,
            timing::TimingPlugin,
            play::PlayPlugin {
                start: options.benchmark.then_some(Mode::Benchmark),
            },
            hud::HudPlugin,
        ))
        .add_systems(Update, toggle_fullscreen)
        .run();
}

/// Command line options. The web build has none.
struct Options {
    benchmark: bool,
    fullscreen: bool,
    size: (u32, u32),
}

const HELP: &str = "\
Options:
  --benchmark       start with the benchmark
  --fullscreen      fill the screen (F11 switches)
  --size 920x690    size of the window";

impl Options {
    fn read() -> Self {
        // The size of the game on the web page.
        let mut options = Self {
            benchmark: false,
            fullscreen: false,
            size: (920, 690),
        };
        let mut args = std::env::args().skip(1);
        while let Some(arg) = args.next() {
            let understood = match arg.as_str() {
                "--benchmark" => {
                    options.benchmark = true;
                    true
                }
                "--fullscreen" => {
                    options.fullscreen = true;
                    true
                }
                "--size" => {
                    let size = args.next().and_then(|size| {
                        let (width, height) = size.split_once('x')?;
                        Some((width.parse().ok()?, height.parse().ok()?))
                    });
                    options.size = size.unwrap_or_default();
                    options.size.0 > 0 && options.size.1 > 0
                }
                _ => false,
            };
            if !understood {
                eprintln!("{HELP}");
                std::process::exit(if arg == "--help" { 0 } else { 2 });
            }
        }
        options
    }
}

/// F11 on desktop. The web page has a button for it.
fn toggle_fullscreen(
    keys: Res<ButtonInput<KeyCode>>,
    mut window: Single<&mut Window, With<PrimaryWindow>>,
) {
    if cfg!(not(target_arch = "wasm32")) && keys.just_pressed(KeyCode::F11) {
        window.mode = match window.mode {
            WindowMode::Windowed => WindowMode::BorderlessFullscreen(MonitorSelection::Current),
            _ => WindowMode::Windowed,
        };
    }
}

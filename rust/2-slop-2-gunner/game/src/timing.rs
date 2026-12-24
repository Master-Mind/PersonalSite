//! Measures how much of a frame Bevy and the drawing code spend working, not
//! counting time spent waiting for the screen. The benchmark reports it next
//! to the game rules' own time.

use crate::draw::DrawFrame;
use bevy::{
    core_pipeline::upscaling::upscaling,
    platform::time::Instant,
    prelude::*,
    render::{Render, RenderApp, RenderSystems, view::window::prepare_windows},
};
use std::sync::{Arc, Mutex};

/// The render world's share. On desktop it runs on its own thread, one frame
/// behind, so it passes its result back through this.
#[derive(Resource, Clone, Default)]
struct RenderWork(Arc<Mutex<f64>>);

#[derive(Resource)]
pub struct FrameTimer {
    started: Instant,
    /// Milliseconds the game rules took this frame. Set by the game.
    pub rules_ms: f64,
    /// Smoothed milliseconds per frame for everything else.
    pub drawing_ms: f64,
}

#[derive(Resource)]
struct RenderTimer {
    started: Instant,
    wait_started: Instant,
    waited: f64,
}

pub struct TimingPlugin;

impl Plugin for TimingPlugin {
    fn build(&self, app: &mut App) {
        let work = RenderWork::default();
        app.insert_resource(work.clone())
            .insert_resource(FrameTimer {
                started: Instant::now(),
                rules_ms: 0.0,
                drawing_ms: 0.0,
            })
            .add_systems(First, |mut timer: ResMut<FrameTimer>| {
                timer.started = Instant::now()
            })
            .add_systems(Last, finish_frame);

        let Some(render_app) = app.get_sub_app_mut(RenderApp) else {
            return;
        };
        let now = Instant::now();
        render_app
            .insert_resource(work)
            .insert_resource(RenderTimer {
                started: now,
                wait_started: now,
                waited: 0.0,
            })
            .add_systems(
                Render,
                (
                    (|mut t: ResMut<RenderTimer>| t.started = Instant::now())
                        .in_set(RenderSystems::ExtractCommands),
                    // The screen can make this one wait for the next refresh.
                    (|mut t: ResMut<RenderTimer>| t.wait_started = Instant::now())
                        .in_set(RenderSystems::PrepareViews)
                        .before(prepare_windows),
                    (|mut t: ResMut<RenderTimer>| t.waited = ms_since(t.wait_started))
                        .in_set(RenderSystems::PrepareViews)
                        .after(prepare_windows),
                ),
            )
            .add_systems(DrawFrame, finish_render.after(upscaling));
    }
}

pub fn ms_since(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1e3
}

fn finish_render(timer: Res<RenderTimer>, work: Res<RenderWork>) {
    *work.0.lock().unwrap() = ms_since(timer.started) - timer.waited;
}

fn finish_frame(mut timer: ResMut<FrameTimer>, render: Res<RenderWork>) {
    let main = ms_since(timer.started) - timer.rules_ms;
    let total = main + *render.0.lock().unwrap();
    timer.drawing_ms += (total - timer.drawing_ms) * 0.1;
    timer.rules_ms = 0.0;
}

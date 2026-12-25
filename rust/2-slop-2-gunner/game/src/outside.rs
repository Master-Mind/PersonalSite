//! Everything outside the game: the web page around it, or the desktop.

use slop_rules::Tuning;

/// A benchmark result, for the page's table or the terminal. Each of them leaves
/// out something the other shows.
#[allow(dead_code)]
pub struct Report {
    pub total: usize,
    pub on_screen: usize,
    pub full: bool,
    pub rules_ms: f64,
    pub drawing_ms: f64,
    pub width: u32,
    pub height: u32,
    pub tuned: bool,
}

/// What the page can tell the game.
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
pub enum Outside {
    Tuning {
        tuning: Tuning,
        changed: bool,
    },
    /// The tuning panel is being used.
    Pause,
    /// The tab was hidden, which stops drawing and would wreck a benchmark.
    Hidden,
}

#[cfg(target_arch = "wasm32")]
pub use web::*;
#[cfg(target_arch = "wasm32")]
mod web {
    use super::*;
    use std::cell::RefCell;
    use wasm_bindgen::prelude::*;

    thread_local! {
        static MESSAGES: RefCell<Vec<Outside>> = const { RefCell::new(Vec::new()) };
    }

    // Called by the page. See public/2-slop-2-gunner-rust/index.html.

    #[wasm_bindgen]
    pub fn set_tuning(json: &str, changed: bool) {
        match Tuning::from_json(json) {
            Ok(tuning) => push(Outside::Tuning { tuning, changed }),
            Err(error) => bevy::log::error!("Ignored settings that don't fit: {error}"),
        }
    }
    #[wasm_bindgen]
    pub fn pause() {
        push(Outside::Pause);
    }
    #[wasm_bindgen]
    pub fn hidden() {
        push(Outside::Hidden);
    }
    fn push(message: Outside) {
        MESSAGES.with_borrow_mut(|messages| messages.push(message));
    }
    pub fn messages() -> Vec<Outside> {
        MESSAGES.take()
    }

    // Provided by the page.
    #[wasm_bindgen(js_namespace = slopPage)]
    extern "C" {
        #[wasm_bindgen(js_name = bestWave)]
        pub fn best_wave() -> u32;
        #[wasm_bindgen(js_name = saveBestWave)]
        pub fn save_best_wave(wave: u32);
        /// A picture from public/assets/2-slop-2-gunner, which the page has
        /// downloaded before starting the game.
        pub fn picture(name: &str) -> Vec<u8>;
        /// How often each sound was due this frame.
        #[wasm_bindgen(js_name = playSounds)]
        pub fn play_sounds(counts: &[u32]);
        #[wasm_bindgen(js_name = reducedMotion)]
        pub fn reduced_motion() -> bool;
        #[wasm_bindgen(js_name = benchmarkDone)]
        fn benchmark_done(
            total: u32,
            on_screen: u32,
            rules_ms: f64,
            drawing_ms: f64,
            width: u32,
            height: u32,
            tuned: bool,
        );
    }

    pub fn report(r: &Report) {
        let (total, on_screen) = (r.total as u32, r.on_screen as u32);
        benchmark_done(
            total,
            on_screen,
            r.rules_ms,
            r.drawing_ms,
            r.width,
            r.height,
            r.tuned,
        );
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub use desktop::*;
#[cfg(not(target_arch = "wasm32"))]
mod desktop {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

    /// Kept until the game closes.
    static BEST_WAVE: AtomicU32 = AtomicU32::new(0);

    pub fn best_wave() -> u32 {
        BEST_WAVE.load(Relaxed)
    }
    pub fn save_best_wave(wave: u32) {
        BEST_WAVE.store(wave, Relaxed);
    }
    pub fn picture(name: &str) -> Vec<u8> {
        let folder = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../public/assets/2-slop-2-gunner/"
        );
        std::fs::read(format!("{folder}{name}")).unwrap_or_else(|error| {
            eprintln!("Can't read {name}: {error}");
            eprintln!("Run `npm run assets:pull` in the repository root first.");
            std::process::exit(1);
        })
    }
    /// Only the web version has sound.
    pub fn play_sounds(_counts: &[u32]) {}
    pub fn reduced_motion() -> bool {
        false
    }
    pub fn messages() -> Vec<Outside> {
        Vec::new()
    }
    pub fn report(r: &Report) {
        println!(
            "Benchmark: {} enemies{}, {} on screen, {:.1} ms game logic, {:.1} ms engine and drawing, {} x {} pixels",
            r.total,
            if r.full { " (the limit)" } else { "" },
            r.on_screen,
            r.rules_ms,
            r.drawing_ms,
            r.width,
            r.height,
        );
    }
}

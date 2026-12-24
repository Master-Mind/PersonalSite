//! Prints one line per crowd size: enemies, on screen, rules ms, sprite list ms.
//! Usage: slop-bench <enemies>...

use slop_bench::Run;
use std::time::Instant;

fn main() {
    let sizes: Vec<usize> = std::env::args()
        .skip(1)
        .map(|a| a.parse().expect("a number"))
        .collect();
    let mut run = Run::benchmark();
    for size in sizes {
        while run.world.count() < size {
            run.step(1.0 / 30.0);
            run.fill();
        }
        // The same measurement as in compare.mjs: medians over 40 steps.
        let (mut steps, mut fills) = (Vec::new(), Vec::new());
        for _ in 0..40 {
            let start = Instant::now();
            run.step(1.0 / 30.0);
            let stepped = Instant::now();
            run.fill();
            fills.push(stepped.elapsed().as_secs_f64() * 1e3);
            steps.push((stepped - start).as_secs_f64() * 1e3);
        }
        steps.sort_by(f64::total_cmp);
        fills.sort_by(f64::total_cmp);
        println!(
            "{} {} {:.3} {:.3}",
            run.world.count(),
            run.on_screen(),
            steps[20],
            fills[20]
        );
    }
}

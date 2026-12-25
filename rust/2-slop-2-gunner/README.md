# 2 Slop 2 Gunner, Rust version

The game from `src/demos/2-slop-2-gunner`, rebuilt with [Bevy](https://bevy.org)
to compare its speed with the JavaScript version. It runs natively, and on the
game page as WebAssembly.

- `rules/`: the game's rules, ported line by line. No engine code.
- `game/`: the Bevy part, with drawing, input, menus and the link to the web page.
- `bench/`: times the rules without drawing anything.

Settings come from the same `tuning.json` as the JavaScript version.

## Setup

On NixOS, run `nix-shell` in this folder. It provides everything below.

Elsewhere, install [rustup](https://rustup.rs). It picks the right Rust version
by itself. On Linux, also install the packages listed in
[Bevy's guide](https://github.com/bevyengine/bevy/blob/v0.20.1/docs/linux_dependencies.md).

The first build compiles all of Bevy, which takes a while.

## Native

The game reads its pictures from `public/assets`. Run `npm run assets:pull` in the
repository root once to get them. Only the web version has sound.

```sh
cargo run --release                             # the game
cargo run --release -- --benchmark              # straight to the benchmark
cargo run --release -- --benchmark --fullscreen # or press F11
cargo run --release -- --size 1200x900          # the web page's size is 920x690
```

The benchmark result is also printed in the terminal.

## Web

`npm run dev` in the repository root downloads the compiled game, so it works
without Rust. Cloudflare's build machines have no Rust either.

After a change here is pushed, the Assets workflow on GitHub builds the game,
checks that it starts, uploads it to R2 and commits the new checksums to
`assets.json`. That commit starts a new Cloudflare preview. Until then, the
preview still has the old game. Run `git pull` afterwards to get that commit.

Changes to `tuning.json` alone don't need a new build, because the page sends the
settings to the game when it starts.

To try a change on this computer first:

```sh
./build-web.sh
```

It needs `wasm-opt` and a matching `wasm-bindgen`, and says so if one is missing.
`npm run dev` then uses your build instead of downloading one. Delete
`public/assets/2-slop-2-gunner/rust` to go back.

## Comparing speed

There are two ways, and they answer different questions.

**The benchmark in the game** counts everything, drawing included. Run it in
both versions on the game page and natively, all at the same size. Full screen
is the easiest way to get that.

**The rules on their own** show the difference between the languages, without
the graphics card or engine getting in the way:

```sh
npm ci                  # once, in the repository root
node bench/compare.mjs
```

This first plays the JavaScript and Rust versions side by side and checks that
every enemy ends up in the same place, so a change to one that is missing in the
other gets noticed. Then it times JavaScript, WebAssembly and native code.

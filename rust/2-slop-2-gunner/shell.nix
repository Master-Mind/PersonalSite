# Everything needed to build and run the game on NixOS: `nix-shell`, then the
# commands in README.md. rustup installs the version in rust-toolchain.toml.
{ pkgs ? import <nixpkgs> { } }:

pkgs.mkShell rec {
  nativeBuildInputs = with pkgs; [
    pkg-config
    rustup
    # wasm-opt, for the web build
    binaryen
  ];
  buildInputs = with pkgs; [
    vulkan-loader
    libx11
    libxcursor
    libxi
    libxrandr
    libxkbcommon
    wayland
  ];
  # Bevy looks for these when it starts rather than when it is built.
  LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath buildInputs;
}

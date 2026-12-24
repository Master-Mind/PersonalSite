# Portfolio Site

## Tech Stack

Solid Start static site hosted on Cloudflare Pages

Work is generally done on a NixOS laptop or in an agent cloud instance.

Main branch gets deployed with manual approval. All other branches get automatic preview deployments.

## Style

Minimalist, but readable on all platforms

## Rules

1. Use worktrees branched from dev for each task unless otherwise specified.
2. Make PRs to merge into dev. Let me know what the Cloudflare preview link is.
3. Never generate images, models, or audio files. If a task calls for such assets to be used, use basic geometric primatives or reuse creative commons assets instead.
4. Keep models, audio, sprites and compiled files out of git. Store them in R2 with `npm run assets:push`, or list them by link in `assets.json` when there is no key at hand. Always record the license, author and source. See "Assets" in README.md.

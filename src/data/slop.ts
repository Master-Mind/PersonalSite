export interface SlopDemo {
  slug: string;
  title: string;
  description: string;
  tags: string[];
}

// Agent-built demos. Each slug maps to src/routes/slop/<slug>.tsx.
export const slopDemos: SlopDemo[] = [
  {
    slug: "slop-gunner",
    title: "Slop Gunner",
    description:
      "Top-down 2D arena shooter. Survive waves of geometric slop for as long as you can.",
    tags: ["PixiJS", "Game"],
  },
  {
    slug: "2-slop-2-gunner",
    title: "2 Slop 2 Gunner",
    description:
      "Isometric 3D shooter with as many enemies on screen as possible, in JavaScript and in Rust, plus a benchmark mode to compare them.",
    tags: ["Babylon.js", "Rust", "Bevy", "Game"],
  },
];

// Ported from the GLSL in render.ts. The screen expects linear color here, so
// the arithmetic on sheet and ground colors is adjusted to look the same.

struct Frame {
    // Half the visible width and depth of ground.
    half_view: vec2<f32>,
    ground_offset: vec2<f32>,
    shake: vec2<f32>,
    line_width: f32,
    player_pull: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var sheet: texture_2d<f32>;
@group(0) @binding(2) var sheet_sampler: sampler;

// The camera's pitch.
const SIN = 0.57735026919;
const COS = 0.81649658093;
const COLUMNS = 16.0;
// In pixels, from sheet.rs: the part of a cell to draw, the space around it and
// the size of the whole sheet.
const CELL = 96.0;
const GUTTER = 4.0;
const SHEET = vec2(1664.0, 832.0);

// Special cells of the sheet, from sprites.rs.
const PLAYER = 48.0;
const CENTERED = 59.0;
const NO_SHADOW = 73.0;

struct Sprite {
    // x, height, y, size
    @location(0) place: vec4<f32>,
    // angle, width scale, frame, flash
    @location(1) look: vec4<f32>,
}

/// Corners of a quad drawn as a strip: x from -0.5 to 0.5, y from 0 to 1.
fn corner(index: u32) -> vec2<f32> {
    return vec2(f32(index & 1u) - 0.5, f32(index >> 1u));
}

/// Screen position of a point given as x, height, y.
fn project(p: vec3<f32>) -> vec4<f32> {
    let up = (p.y - frame.shake.y) * COS + p.z * SIN;
    let away = p.z * COS - p.y * SIN;
    let half_height = frame.half_view.y * SIN;
    // Depth runs from 1 (near) to 0 (far).
    let depth = 1.0 - (away + 3000.0) / 8000.0;
    return vec4((p.x - frame.shake.x) / frame.half_view.x, up / half_height, depth, 1.0);
}

// ---- Sprites ---------------------------------------------------------------

struct SpriteVertex {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    // Brightness, then share of white.
    @location(1) tint: vec2<f32>,
}

@vertex
fn sprite_vertex(@builtin(vertex_index) index: u32, sprite: Sprite) -> SpriteVertex {
    let at = corner(index);
    let cell = sprite.look.z;
    let centered = step(CENTERED - 0.5, cell);
    var p = (at - vec2(0.0, 0.5 * centered)) * sprite.place.w;
    p.x *= sprite.look.y;
    let s = sin(sprite.look.x);
    let c = cos(sprite.look.x);
    p = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    // Billboard: spread along the camera's right and up axes. Every corner then
    // has the same depth, so sprites sort cleanly by where they stand.
    var world = sprite.place.xyz + vec3(p.x, p.y * COS, p.y * SIN);
    // Moving toward the camera changes what is in front, not the screen position.
    let is_player = step(PLAYER - 0.5, cell) * step(cell, PLAYER + 7.5);
    world += vec3(0.0, SIN, -COS) * frame.player_pull * is_player;

    var out: SpriteVertex;
    out.position = project(world);
    let row = floor((cell + 0.5) / COLUMNS);
    let column = cell - row * COLUMNS;
    let inside = vec2(at.x + 0.5, 1.0 - at.y) * CELL + GUTTER;
    out.uv = (vec2(column, row) * (CELL + 2.0 * GUTTER) + inside) / SHEET;
    let flash = sprite.look.w;
    let white = max(flash, 0.0);
    out.tint = vec2(pow(1.0 + min(flash, 0.0), 2.2), white * white);
    return out;
}

@fragment
fn sprite_fragment(in: SpriteVertex) -> @location(0) vec4<f32> {
    let color = textureSample(sheet, sheet_sampler, in.uv);
    if color.a < 0.5 {
        discard;
    }
    return vec4(mix(color.rgb * in.tint.x, vec3(1.0), in.tint.y), 1.0);
}

// ---- Shadows ---------------------------------------------------------------

struct ShadowVertex {
    @builtin(position) position: vec4<f32>,
    @location(0) corner: vec2<f32>,
}

@vertex
fn shadow_vertex(@builtin(vertex_index) index: u32, sprite: Sprite) -> ShadowVertex {
    var out: ShadowVertex;
    out.corner = (corner(index) - vec2(0.0, 0.5)) * 2.0;
    let casts = 1.0 - step(NO_SHADOW - 0.5, sprite.look.z);
    let radius = casts * sprite.place.w * 0.32 / (1.0 + sprite.place.y / 90.0);
    let flat_corner = vec3(out.corner.x, 0.0, out.corner.y) * radius;
    out.position = project(vec3(sprite.place.x, 0.0, sprite.place.z) + flat_corner);
    return out;
}

@fragment
fn shadow_fragment(in: ShadowVertex) -> @location(0) vec4<f32> {
    if dot(in.corner, in.corner) > 1.0 {
        discard;
    }
    return vec4(0.0048, 0.0048, 0.0061, 1.0);
}

// ---- Ground ----------------------------------------------------------------

const TILE = 56.0;

struct GroundVertex {
    @builtin(position) position: vec4<f32>,
    @location(0) ground: vec2<f32>,
}

@vertex
fn ground_vertex(@builtin(vertex_index) index: u32) -> GroundVertex {
    let at = (corner(index) - vec2(0.0, 0.5)) * 2.0;
    var out: GroundVertex;
    out.position = vec4(at, 0.0, 1.0);
    out.ground = at * frame.half_view;
    return out;
}

fn hash(cell: vec2<f32>) -> f32 {
    var p = fract(cell * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
}

fn to_linear(c: vec3<f32>) -> vec3<f32> {
    return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

@fragment
fn ground_fragment(in: GroundVertex) -> @location(0) vec4<f32> {
    // Tile space: the ground turned 45 degrees.
    let g = in.ground;
    let t = (vec2(g.x + g.y, g.y - g.x) * 0.70710678 + frame.ground_offset) / TILE;
    let cell = floor(t) - 256.0 * floor(floor(t) / 256.0);
    let f = fract(t);
    let shade = hash(cell);
    var color = vec3(0.100, 0.102, 0.122) + shade * 0.022;
    if shade > 0.93 {
        color += vec3(0.022, 0.030, 0.022);
    }
    let edge = min(f, 1.0 - f) * TILE;
    let w = frame.line_width;
    let grid_line = 1.0 - smoothstep(0.5 * w, 1.5 * w, min(edge.x, edge.y));
    return vec4(to_linear(mix(color, vec3(0.165, 0.168, 0.200), grid_line)), 1.0);
}

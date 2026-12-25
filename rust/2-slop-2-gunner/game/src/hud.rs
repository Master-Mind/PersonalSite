//! Text, health bar, menus and buttons, styled like `hud.css`.

use crate::{
    draw::DrawFrame,
    play::{Action, Game, Hud, Overlay, PlaySet},
};
use bevy::{
    input::touch::Touches, prelude::*, render::camera::CameraRenderGraph, ui::UiGlobalTransform,
    window::PrimaryWindow,
};

const TEXT: Color = Color::srgb_u8(0xed, 0xed, 0xed);
const SOFT_TEXT: Color = Color::srgb_u8(0xb8, 0xb8, 0xbd);
const BUTTON: Color = Color::srgb_u8(0x1c, 0x1c, 0x22);
const BUTTON_HOVER: Color = Color::srgb_u8(0x2a, 0x2a, 0x33);
const BUTTON_EDGE: Color = Color::srgb_u8(0x55, 0x55, 0x5f);
const WARNING: Color = Color::srgb_u8(0xf2, 0xd1, 0x5c);
const WARNING_BLINK: Color = Color::srgb_u8(0xff, 0x4d, 0x4d);
/// Seconds per color. Slow enough to be safe for people who are sensitive to
/// flashing.
const BLINK_TIME: f32 = 0.4;
const HEALTH: Color = Color::srgb_u8(0xe0, 0x60, 0x7e);
const HEALTH_EMPTY: Color = Color::srgb_u8(0x2a, 0x2a, 0x2c);

pub struct HudPlugin;

impl Plugin for HudPlugin {
    fn build(&self, app: &mut App) {
        app.add_systems(Startup, setup)
            .add_systems(PreUpdate, press_buttons)
            .add_systems(
                Update,
                (show_text, show_warning, show_overlay).after(PlaySet),
            );
    }
}

#[derive(Component)]
struct Status;
#[derive(Component)]
struct Warning;
#[derive(Component)]
struct Weapons;
#[derive(Component)]
struct HealthBar;
#[derive(Component)]
struct HealthFill;
#[derive(Component)]
struct OverlayRoot;
#[derive(Component)]
struct ActionButton(Action);

fn text(content: &str, size: f32, color: Color) -> impl Bundle {
    (
        Text::new(content),
        TextFont::from_font_size(FontSize::Px(size)),
        TextColor(color),
        TextLayout::justify(Justify::Center),
    )
}

fn setup(mut commands: Commands) {
    commands.spawn((
        Camera2d,
        Camera {
            clear_color: Color::srgb(0.067, 0.067, 0.078).into(),
            ..default()
        },
        // Sprites are cut out pixel by pixel, which antialiasing doesn't smooth.
        Msaa::Off,
        CameraRenderGraph::new(DrawFrame),
    ));
    let shadow = TextShadow {
        offset: Vec2::splat(1.0),
        color: Color::BLACK,
    };
    commands.spawn((
        Node {
            position_type: PositionType::Absolute,
            top: px(10),
            left: px(12),
            // Room for the web page's full screen button.
            right: px(126),
            flex_direction: FlexDirection::Column,
            row_gap: px(6),
            ..default()
        },
        children![
            (
                Status,
                Text::default(),
                TextFont::from_font_size(FontSize::Px(14.0)),
                TextColor(TEXT),
                shadow,
            ),
            (
                HealthBar,
                Node {
                    width: px(160),
                    height: px(10),
                    border: px(1).all(),
                    ..default()
                },
                BorderColor::all(Color::BLACK),
                BackgroundColor(HEALTH_EMPTY),
                children![(
                    HealthFill,
                    Node {
                        width: percent(100),
                        height: percent(100),
                        ..default()
                    },
                    BackgroundColor(HEALTH),
                )],
            ),
        ],
    ));
    commands.spawn((
        Warning,
        text("", 34.0, WARNING),
        shadow,
        Node {
            position_type: PositionType::Absolute,
            left: px(12),
            right: px(12),
            ..default()
        },
    ));
    commands.spawn((
        Weapons,
        Text::default(),
        TextFont::from_font_size(FontSize::Px(14.0)),
        TextColor(TEXT),
        shadow,
        Node {
            position_type: PositionType::Absolute,
            bottom: px(10),
            left: px(12),
            right: px(12),
            ..default()
        },
    ));
}

fn show_text(
    hud: Res<Hud>,
    mut texts: ParamSet<(
        Single<&mut Text, With<Status>>,
        Single<&mut Text, With<Weapons>>,
    )>,
    mut bar: Single<&mut Visibility, With<HealthBar>>,
    mut fill: Single<&mut Node, With<HealthFill>>,
) {
    if !hud.is_changed() {
        return;
    }
    let status = hud.status.clone().unwrap_or_default();
    if texts.p0().0 != status {
        texts.p0().0 = status;
    }
    if texts.p1().0 != hud.weapons {
        texts.p1().0 = hud.weapons.clone();
    }
    bar.set_if_neq(match hud.health {
        Some(_) => Visibility::Inherited,
        None => Visibility::Hidden,
    });
    let width = percent(hud.health.unwrap_or(0.0) * 100.0);
    if fill.width != width {
        fill.width = width;
    }
}

fn show_warning(
    hud: Res<Hud>,
    time: Res<Time<Real>>,
    window: Single<&Window, With<PrimaryWindow>>,
    warning: Single<(&mut Text, &mut TextFont, &mut TextColor, &mut Node), With<Warning>>,
) {
    let (mut text, mut font, mut color, mut node) = warning.into_inner();
    // Not behind the menu.
    if hud.warning.is_empty() || hud.overlay.is_some() {
        if !text.0.is_empty() {
            text.0.clear();
        }
        return;
    }
    let size = (window.width() * 0.045).clamp(18.0, 34.0);
    // Characters are 0.6 times as wide as the font size. Without room for one
    // line, each sentence gets its own.
    let fits = hud.warning.len() as f32 * 0.6 * size <= window.width() - 24.0;
    let shown = if fits {
        hud.warning.clone()
    } else {
        hud.warning.replace("! ", "!\n")
    };
    if text.0 != shown {
        text.0 = shown;
    }
    let red = time.elapsed_secs() % (2.0 * BLINK_TIME) < BLINK_TIME;
    let blink = red && !crate::outside::reduced_motion();
    color.set_if_neq(TextColor(if blink { WARNING_BLINK } else { WARNING }));
    let size = FontSize::Px(size);
    if font.font_size != size {
        font.font_size = size;
    }
    // Above the player, who is always in the middle.
    let top = px((window.height() * 0.24).max(76.0));
    if node.top != top {
        node.top = top;
    }
}

fn show_overlay(
    mut commands: Commands,
    hud: Res<Hud>,
    window: Single<&Window, With<PrimaryWindow>>,
    shown: Query<Entity, With<OverlayRoot>>,
    mut current: Local<Option<(String, f32)>>,
) {
    // Every overlay has its own title, so that is enough to tell them apart.
    // The width decides the size of the title.
    let next = hud
        .overlay
        .as_ref()
        .map(|overlay| (overlay.title.clone(), window.width()));
    if *current == next {
        return;
    }
    *current = next;
    for entity in &shown {
        commands.entity(entity).despawn();
    }
    if let Some(overlay) = &hud.overlay {
        spawn_overlay(&mut commands, overlay, window.width());
    }
}

fn spawn_overlay(commands: &mut Commands, overlay: &Overlay, width: f32) {
    commands
        .spawn((
            OverlayRoot,
            Node {
                position_type: PositionType::Absolute,
                width: percent(100),
                height: percent(100),
                padding: px(16).all(),
                flex_direction: FlexDirection::Column,
                align_items: AlignItems::Center,
                justify_content: JustifyContent::Center,
                row_gap: px(8),
                ..default()
            },
            BackgroundColor(Color::srgba(0.0, 0.0, 0.0, 0.65)),
        ))
        .with_children(|root| {
            root.spawn(text(&overlay.title, (width * 0.06).clamp(24.0, 44.0), TEXT));
            for line in &overlay.lines {
                root.spawn((
                    text(line, 14.0, SOFT_TEXT),
                    Node {
                        max_width: px(372),
                        ..default()
                    },
                ));
            }
            root.spawn(Node {
                column_gap: px(10),
                margin: px(12).top(),
                ..default()
            })
            .with_children(|row| {
                for &(label, action) in &overlay.buttons {
                    row.spawn((
                        ActionButton(action),
                        Node {
                            padding: UiRect::axes(px(18), px(9)),
                            border: px(1).all(),
                            border_radius: BorderRadius::all(px(6)),
                            ..default()
                        },
                        BorderColor::all(BUTTON_EDGE),
                        BackgroundColor(BUTTON),
                        children![text(label, 14.0, TEXT)],
                    ));
                }
            });
        });
}

/// Buttons react when a press that started on them ends on them. Enter picks
/// the first one.
fn press_buttons(
    mut game: ResMut<Game>,
    mut hud: ResMut<Hud>,
    window: Single<&Window, With<PrimaryWindow>>,
    mouse: Res<ButtonInput<MouseButton>>,
    touches: Res<Touches>,
    keys: Res<ButtonInput<KeyCode>>,
    mut buttons: Query<(
        Entity,
        &ActionButton,
        &ComputedNode,
        &UiGlobalTransform,
        &mut BackgroundColor,
    )>,
    mut held: Local<Option<Entity>>,
) {
    let scale = window.scale_factor();
    let pressed = touches.iter_just_pressed().next().map(|t| t.position());
    let released = touches.iter_just_released().next().map(|t| t.position());
    let pointer = pressed.or(released).or(window.cursor_position());
    let down = pressed.is_some() || mouse.just_pressed(MouseButton::Left);
    let up = released.is_some() || mouse.just_released(MouseButton::Left);

    let mut over = None;
    for (entity, button, node, transform, mut color) in &mut buttons {
        let inside = pointer.is_some_and(|p| node.contains_point(*transform, p * scale));
        if inside {
            over = Some((entity, button.0));
        }
        color.set_if_neq(BackgroundColor(if inside { BUTTON_HOVER } else { BUTTON }));
    }
    if down {
        *held = over.map(|(entity, _)| entity);
    }
    let mut action = None;
    if up {
        action = over
            .filter(|&(entity, _)| *held == Some(entity))
            .map(|(_, action)| action);
        *held = None;
    }
    if keys.just_pressed(KeyCode::Enter) {
        action = hud
            .overlay
            .as_ref()
            .and_then(|o| o.buttons.first())
            .map(|&(_, action)| action);
    }
    if let Some(action) = action {
        game.act(action, &mut hud);
    }
}

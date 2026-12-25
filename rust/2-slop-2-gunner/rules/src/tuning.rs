//! Settings, read from the same `tuning.json` as the TypeScript version.

use serde::Deserialize;

pub const PLAYER_RADIUS: f64 = 9.0;
pub const PICKUP_RADIUS: f64 = 12.0;
pub const BULLET_RADIUS: f64 = 3.0;

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tuning {
    pub waves: Waves,
    pub enemy: Enemy,
    pub launch: Launch,
    pub player: Player,
    pub pickups: Pickups,
    pub gun: Gun,
    pub mortar: Mortar,
    pub missile: Missile,
    pub frame_rate: FrameRate,
}

/// How far killed enemies fly when their health goes as far below zero as an
/// average enemy has above it.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Launch {
    pub height: f64,
    pub distance: f64,
    pub exponent: f64,
}

/// In frames per second.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct FrameRate {
    pub warn: f64,
    /// The game is over below this.
    pub fail: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Waves {
    pub first: f64,
    pub growth: f64,
    pub seconds: f64,
    pub spawn_share: f64,
    pub clear_delay: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Enemy {
    pub speed: f64,
    pub hp: f64,
    pub hp_spread: f64,
    pub touch_damage: f64,
    pub radius: f64,
    pub spacing: f64,
    pub recover: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Player {
    pub speed: f64,
    pub hp: f64,
    pub invuln: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pickups {
    pub first: f64,
    pub every: f64,
    pub max: f64,
    pub rate_bonus: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gun {
    pub start_level: f64,
    pub rate: f64,
    pub damage: f64,
    pub speed: f64,
    pub life: f64,
    pub spread: f64,
}

/// The part of a weapon that describes its explosion.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Blast {
    /// Full damage inside this radius.
    pub inner: f64,
    /// Damage tapers to zero at this radius.
    pub outer: f64,
    pub damage: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Mortar {
    pub start_level: f64,
    pub rate: f64,
    #[serde(flatten)]
    pub blast: Blast,
    pub speed: f64,
    pub launch_time: f64,
    pub arc_base: f64,
    pub arc_per_unit: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Missile {
    pub start_level: f64,
    pub rate: f64,
    #[serde(flatten)]
    pub blast: Blast,
    pub speed: f64,
    pub turn: f64,
    pub turn_growth: f64,
    pub cruise: f64,
    pub climb_time: f64,
    pub dive_distance: f64,
    pub life: f64,
}

impl Tuning {
    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(json)
    }
}

impl Default for Tuning {
    /// The checked-in values, as they were when this was compiled.
    fn default() -> Self {
        Self::from_json(include_str!(
            "../../../../src/demos/2-slop-2-gunner/tuning.json"
        ))
        .expect("tuning.json should match the Tuning struct")
    }
}

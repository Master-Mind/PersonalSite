//! Draws the world: ground, shadows and sprites, each in a single draw call.
//! Making every enemy its own Bevy sprite would spend the frame on bookkeeping.

use crate::sheet;
use bevy::{
    asset::uuid_handle,
    core_pipeline::{core_2d::CORE_2D_DEPTH_FORMAT, upscaling::upscaling},
    ecs::schedule::ScheduleLabel,
    mesh::VertexBufferLayout,
    prelude::*,
    render::{
        MainWorld, Render, RenderApp, RenderStartup, RenderSystems,
        render_resource::{
            binding_types::{sampler, texture_2d, uniform_buffer_sized},
            *,
        },
        renderer::{RenderContext, RenderDevice, RenderQueue, ViewQuery},
        view::{ViewDepthStencilTexture, ViewTarget},
    },
    ui_render::ui_pass,
};
use bytemuck::{Pod, Zeroable};
use slop_rules::sprites::Sprite;
use std::num::NonZero;

const SHADER: Handle<Shader> = uuid_handle!("5b6f2f0e-7d0c-4c1b-9a53-2c2f0a6d2b51");

/// Matches `Frame` in draw.wgsl.
#[repr(C)]
#[derive(Clone, Copy, Default, Pod, Zeroable)]
pub struct FrameUniform {
    pub half_view: [f32; 2],
    pub ground_offset: [f32; 2],
    pub shake: [f32; 2],
    pub line_width: f32,
    pub player_pull: f32,
}

/// What to draw this frame. The game fills it in, and the render world swaps it
/// for last frame's, so the list is never copied or allocated again.
#[derive(Resource, Default)]
pub struct Picture {
    pub sprites: Vec<Sprite>,
    pub frame: FrameUniform,
}

/// Everything drawn in a frame, set on the camera in place of Bevy's 2D
/// pipeline. That has passes for sprites and meshes which this game doesn't
/// use, and even when empty, each one reads and writes the whole picture.
#[derive(ScheduleLabel, Clone, Debug, PartialEq, Eq, Hash)]
pub struct DrawFrame;

pub struct DrawPlugin;

impl Plugin for DrawPlugin {
    fn build(&self, app: &mut App) {
        app.init_resource::<Picture>();
        let shader = Shader::from_wgsl(include_str!("draw.wgsl"), "draw.wgsl");
        let _ = app
            .world_mut()
            .resource_mut::<Assets<Shader>>()
            .insert(&SHADER, shader);

        let Some(render_app) = app.get_sub_app_mut(RenderApp) else {
            return;
        };
        render_app
            .init_resource::<Picture>()
            .add_systems(RenderStartup, create_pipelines)
            .add_systems(ExtractSchedule, take_picture)
            .add_systems(Render, upload.in_set(RenderSystems::PrepareResources))
            .add_systems(DrawFrame, (draw, ui_pass, upscaling).chain());
    }
}

fn take_picture(mut main: ResMut<MainWorld>, mut mine: ResMut<Picture>) {
    std::mem::swap(&mut *main.resource_mut::<Picture>(), &mut *mine);
}

#[derive(Resource)]
struct Drawing {
    ground: CachedRenderPipelineId,
    shadows: CachedRenderPipelineId,
    sprites: CachedRenderPipelineId,
    bind_group: BindGroup,
    uniform: Buffer,
    /// Room for `capacity` sprites.
    instances: Buffer,
    capacity: usize,
}

fn instance_buffer(device: &RenderDevice, capacity: usize) -> Buffer {
    device.create_buffer(&BufferDescriptor {
        label: Some("sprites"),
        size: (capacity * size_of::<Sprite>()) as u64,
        usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn create_pipelines(
    mut commands: Commands,
    device: Res<RenderDevice>,
    queue: Res<RenderQueue>,
    pipelines: Res<PipelineCache>,
) {
    let uniform = device.create_buffer(&BufferDescriptor {
        label: Some("frame"),
        size: size_of::<FrameUniform>() as u64,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let texture = device.create_texture_with_data(
        &queue,
        &TextureDescriptor {
            label: Some("sprite sheet"),
            size: Extent3d {
                width: sheet::COLUMNS * sheet::CELL,
                height: sheet::ROWS * sheet::CELL,
                depth_or_array_layers: 1,
            },
            mip_level_count: sheet::MIP_LEVELS,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8UnormSrgb,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            view_formats: &[],
        },
        default(),
        &sheet::draw(),
    );
    let filter = device.create_sampler(&SamplerDescriptor {
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        mipmap_filter: MipmapFilterMode::Linear,
        ..default()
    });

    let layout = BindGroupLayoutDescriptor::new(
        "draw",
        &BindGroupLayoutEntries::sequential(
            ShaderStages::VERTEX_FRAGMENT,
            (
                uniform_buffer_sized(false, NonZero::new(size_of::<FrameUniform>() as u64)),
                texture_2d(TextureSampleType::Float { filterable: true }),
                sampler(SamplerBindingType::Filtering),
            ),
        ),
    );
    let bind_group = device.create_bind_group(
        "draw",
        &pipelines.get_bind_group_layout(&layout),
        &BindGroupEntries::sequential((
            uniform.as_entire_binding(),
            &texture.create_view(&TextureViewDescriptor::default()),
            &filter,
        )),
    );

    let instance = VertexBufferLayout::from_vertex_formats(
        VertexStepMode::Instance,
        [VertexFormat::Float32x4, VertexFormat::Float32x4],
    );
    let pipeline = |name: &'static str, buffers: Vec<VertexBufferLayout>, solid: bool| {
        pipelines.queue_render_pipeline(RenderPipelineDescriptor {
            label: Some(name.into()),
            layout: vec![layout.clone()],
            vertex: VertexState {
                shader: SHADER,
                entry_point: Some(format!("{name}_vertex").into()),
                buffers,
                ..default()
            },
            primitive: PrimitiveState {
                topology: PrimitiveTopology::TriangleStrip,
                ..default()
            },
            // Only sprites hide each other. The rest lies flat underneath.
            depth_stencil: Some(DepthStencilState {
                format: CORE_2D_DEPTH_FORMAT,
                depth_write_enabled: Some(solid),
                depth_compare: Some(if solid {
                    CompareFunction::GreaterEqual
                } else {
                    CompareFunction::Always
                }),
                stencil: default(),
                bias: default(),
            }),
            fragment: Some(FragmentState {
                shader: SHADER,
                entry_point: Some(format!("{name}_fragment").into()),
                targets: vec![Some(ColorTargetState {
                    format: TextureFormat::Rgba8UnormSrgb,
                    blend: None,
                    write_mask: ColorWrites::ALL,
                })],
                ..default()
            }),
            ..default()
        })
    };

    let capacity = 16_384;
    commands.insert_resource(Drawing {
        ground: pipeline("ground", vec![], false),
        shadows: pipeline("shadow", vec![instance.clone()], false),
        sprites: pipeline("sprite", vec![instance], true),
        bind_group,
        uniform,
        instances: instance_buffer(&device, capacity),
        capacity,
    });
}

/// Copies this frame's sprites to the GPU.
fn upload(
    picture: Res<Picture>,
    drawing: Option<ResMut<Drawing>>,
    device: Res<RenderDevice>,
    queue: Res<RenderQueue>,
) {
    let Some(mut drawing) = drawing else { return };
    if picture.sprites.len() > drawing.capacity {
        drawing.capacity = picture.sprites.len().next_power_of_two();
        drawing.instances = instance_buffer(&device, drawing.capacity);
    }
    queue.write_buffer(&drawing.uniform, 0, bytemuck::bytes_of(&picture.frame));
    queue.write_buffer(
        &drawing.instances,
        0,
        bytemuck::cast_slice(&picture.sprites),
    );
}

fn draw(
    view: ViewQuery<(&ViewTarget, &ViewDepthStencilTexture)>,
    picture: Res<Picture>,
    drawing: Option<Res<Drawing>>,
    pipelines: Res<PipelineCache>,
    mut ctx: RenderContext,
) {
    let Some(drawing) = drawing else { return };
    let [Some(ground), Some(shadows), Some(sprites)] =
        [drawing.ground, drawing.shadows, drawing.sprites]
            .map(|id| pipelines.get_render_pipeline(id))
    else {
        return;
    };
    let (target, depth) = view.into_inner();
    let mut pass = ctx.begin_tracked_render_pass(RenderPassDescriptor {
        label: Some("draw"),
        color_attachments: &[Some(target.get_color_attachment())],
        // Nothing reads the depth later. Phones save time by not writing it back.
        depth_stencil_attachment: Some(depth.get_attachment(StoreOp::Discard)),
        ..default()
    });
    let count = picture.sprites.len() as u32;
    pass.set_bind_group(0, &drawing.bind_group, &[]);
    pass.set_render_pipeline(ground);
    pass.draw(0..4, 0..1);
    pass.set_vertex_buffer(0, drawing.instances.slice(..));
    for pipeline in [shadows, sprites] {
        pass.set_render_pipeline(pipeline);
        pass.draw(0..4, 0..count);
    }
}

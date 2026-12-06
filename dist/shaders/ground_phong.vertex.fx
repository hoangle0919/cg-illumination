#version 300 es
precision highp float;

// Attributes
in vec3 position;
in vec2 uv;

// Uniforms
// projection 3D to 2D
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
// height displacement
uniform vec2 ground_size;
uniform float height_scalar;
uniform sampler2D heightmap;
// material
uniform vec2 texture_scale;

// Output
out vec3 model_position;
out vec3 model_normal;
out vec2 model_uv;

// Black shifts down height_scalar units, 50% gray stays put, white shifts up
float displacement(vec2 coord) {
    return height_scalar * 2.0 * (texture(heightmap, coord).r - 0.5);
}

void main() {
    // Get initial position of vertex (prior to height displacement)
    vec4 world_pos = world * vec4(position, 1.0);
    float base_y = world_pos.y;

    // Shift this vertex up or down based on the heightmap
    world_pos.y = base_y + displacement(uv);

    // Normal comes from 2 nearby points - one to the right, one above
    float delta = 0.001;
    vec3 p = world_pos.xyz;
    vec3 p_right = vec3(p.x + delta * ground_size.x, base_y + displacement(uv + vec2(delta, 0.0)), p.z);
    vec3 p_above = vec3(p.x, base_y + displacement(uv + vec2(0.0, delta)), p.z + delta * ground_size.y);

    // Pass vertex position onto the fragment shader
    model_position = p;
    // Pass vertex normal onto the fragment shader
    model_normal = normalize(cross(p_above - p, p_right - p));
    // Pass vertex texcoord onto the fragment shader
    model_uv = uv * texture_scale;

    // Transform and project vertex from 3D world-space to 2D screen-space
    gl_Position = projection * view * world_pos;
}

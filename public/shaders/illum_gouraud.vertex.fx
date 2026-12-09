#version 300 es
precision highp float;

// Attributes
in vec3 position;
in vec3 normal;
in vec2 uv;

// Uniforms
// projection 3D to 2D
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
// material
uniform vec2 texture_scale;
uniform float mat_shininess;
// camera
uniform vec3 camera_position;
// lights
uniform int num_lights;
uniform vec3 light_positions[8];
uniform vec3 light_colors[8]; // Ip

// Output
out vec2 model_uv;
out vec3 diffuse_illum;
out vec3 specular_illum;

void main() {
    // Vertex position and normal in world space
    // inverse transpose keeps normals correct under non-uniform scaling
    vec4 world_pos = world * vec4(position, 1.0);
    vec3 P = world_pos.xyz;
    vec3 N = normalize(transpose(inverse(mat3(world))) * normal);
    vec3 V = normalize(camera_position - P);

    // Illumination is computed per vertex, then interpolated across the triangle
    diffuse_illum = vec3(0.0, 0.0, 0.0);
    specular_illum = vec3(0.0, 0.0, 0.0);
    for (int i = 0; i < num_lights; i++) {
        vec3 L = normalize(light_positions[i] - P);
        float n_dot_l = dot(N, L);
        if (n_dot_l > 0.0) {
            vec3 R = normalize(2.0 * n_dot_l * N - L);
            float r_dot_v = max(dot(R, V), 0.0);
            diffuse_illum += light_colors[i] * n_dot_l;
            specular_illum += light_colors[i] * pow(r_dot_v, mat_shininess);
        }
    }

    // Pass vertex texcoord onto the fragment shader
    model_uv = uv * texture_scale;

    // Transform and project vertex from 3D world-space to 2D screen-space
    gl_Position = projection * view * world_pos;
}

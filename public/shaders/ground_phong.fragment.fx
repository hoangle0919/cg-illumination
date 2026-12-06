#version 300 es
precision mediump float;

// Input
in vec3 model_position;
in vec3 model_normal;
in vec2 model_uv;

// Uniforms
// material
uniform vec3 mat_color;
uniform vec3 mat_specular;
uniform float mat_shininess;
uniform sampler2D mat_texture;
// camera
uniform vec3 camera_position;
// lights
uniform vec3 ambient; // Ia
uniform int num_lights;
uniform vec3 light_positions[8];
uniform vec3 light_colors[8]; // Ip

// Output
out vec4 FragColor;

void main() {
    // Material color is the object color multiplied by its texture
    vec3 material_color = mat_color * texture(mat_texture, model_uv).rgb;

    vec3 N = normalize(model_normal);
    vec3 V = normalize(camera_position - model_position);

    // Ambient
    vec3 light_total = ambient * material_color;

    // Diffuse + specular from every point light in the scene
    for (int i = 0; i < num_lights; i++) {
        vec3 L = normalize(light_positions[i] - model_position);
        float n_dot_l = max(dot(N, L), 0.0);
        vec3 R = normalize(2.0 * n_dot_l * N - L);
        float r_dot_v = max(dot(R, V), 0.0);

        light_total += light_colors[i] * (material_color * n_dot_l +
                                          mat_specular * pow(r_dot_v, mat_shininess));
    }

    // Color
    FragColor = vec4(clamp(light_total, 0.0, 1.0), 1.0);
}

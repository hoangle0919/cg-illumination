import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';

const BASE_URL = import.meta.env.BASE_URL || '/';
const LIGHT_MOVE_STEP = 0.5;

// Build a checkerboard texture in memory (no image file needed)
function createCheckerboardTexture(scene, size, color_a, color_b) {
    let data = new Uint8Array(size * size * 3);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let color = ((x + y) % 2 === 0) ? color_a : color_b;
            let idx = 3 * (y * size + x);
            data[idx] = color[0];
            data[idx + 1] = color[1];
            data[idx + 2] = color[2];
        }
    }
    // nearest sampling keeps the squares crisp instead of blurring them
    let texture = RawTexture.CreateRGBTexture(data, size, size, scene, true, false,
                                              Texture.NEAREST_SAMPLINGMODE);
    texture.wrapU = Texture.WRAP_ADDRESSMODE;
    texture.wrapV = Texture.WRAP_ADDRESSMODE;
    return texture;
}

// Build a vertical stripe texture in memory
function createStripeTexture(scene, size, color_a, color_b) {
    let data = new Uint8Array(size * size * 3);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let color = (x % 2 === 0) ? color_a : color_b;
            let idx = 3 * (y * size + x);
            data[idx] = color[0];
            data[idx + 1] = color[1];
            data[idx + 2] = color[2];
        }
    }
    // nearest sampling keeps the squares crisp instead of blurring them
    let texture = RawTexture.CreateRGBTexture(data, size, size, scene, true, false,
                                              Texture.NEAREST_SAMPLINGMODE);
    texture.wrapU = Texture.WRAP_ADDRESSMODE;
    texture.wrapV = Texture.WRAP_ADDRESSMODE;
    return texture;
}

// Custom model: a faceted gem (flat table on top, pointed bottom)
// sides = 8 gives 8 (table) + 16 (crown) + 16 (girdle) + 8 (pavilion) = 48 triangles
function createGemModel(name, scene, sides = 8) {
    // rings from top to bottom: radius, height, texture v coordinate
    const rings = [
        {radius: 0.5, y:  0.75, v: 1.0},   // edge of the flat table
        {radius: 1.0, y:  0.45, v: 0.75},  // top of the girdle
        {radius: 1.0, y:  0.25, v: 0.6}    // bottom of the girdle
    ];
    const table_center = {pos: new Vector3(0.0, 0.75, 0.0)};
    const apex = {pos: new Vector3(0.0, -0.75, 0.0)};

    function ringPoint(ring, i) {
        let angle = 2.0 * Math.PI * i / sides;
        return {
            pos: new Vector3(ring.radius * Math.cos(angle), ring.y, ring.radius * Math.sin(angle)),
            uv: [i / sides, ring.v]
        };
    }

    let positions = [];
    let normals = [];
    let uvs = [];
    let indices = [];

    // Each triangle gets its own 3 vertices so every facet has a flat normal
    function addTriangle(a, b, c) {
        let normal = Vector3.Cross(b.pos.subtract(a.pos), c.pos.subtract(a.pos));
        let centroid = a.pos.add(b.pos).add(c.pos).scale(1.0 / 3.0);
        // the gem is convex and contains the origin, so outward normals point away from it
        if (Vector3.Dot(normal, centroid) < 0.0) {
            [b, c] = [c, b];
            normal = normal.negate();
        }
        normal.normalize();
        [a, b, c].forEach((vert) => {
            indices.push(positions.length / 3);
            positions.push(vert.pos.x, vert.pos.y, vert.pos.z);
            normals.push(normal.x, normal.y, normal.z);
            uvs.push(vert.uv[0], vert.uv[1]);
        });
    }

    for (let i = 0; i < sides; i++) {
        let u_mid = (i + 0.5) / sides;

        // table: fan around the top center
        addTriangle({pos: table_center.pos, uv: [u_mid, 1.0]},
                    ringPoint(rings[0], i), ringPoint(rings[0], i + 1));

        // crown and girdle: two triangles per quad between neighboring rings
        for (let k = 0; k < rings.length - 1; k++) {
            let a0 = ringPoint(rings[k], i);
            let a1 = ringPoint(rings[k], i + 1);
            let b0 = ringPoint(rings[k + 1], i);
            let b1 = ringPoint(rings[k + 1], i + 1);
            addTriangle(a0, a1, b0);
            addTriangle(b0, a1, b1);
        }

        // pavilion: fan down to the bottom point
        addTriangle(ringPoint(rings[rings.length - 1], i),
                    ringPoint(rings[rings.length - 1], i + 1),
                    {pos: apex.pos, uv: [u_mid, 0.0]});
    }

    let gem = new Mesh(name, scene);
    let vertex_data = new VertexData();
    vertex_data.positions = positions;
    vertex_data.normals = normals;
    vertex_data.uvs = uvs;
    vertex_data.indices = indices;
    vertex_data.applyToMesh(gem);

    return gem;
}

class Renderer {
    constructor(canvas, engine, material_callback, ground_mesh_callback) {
        this.canvas = canvas;
        this.engine = engine;
        this.scenes = [
            {
                scene: new Scene(this.engine),
                background_color: new Color4(0.1, 0.1, 0.1, 1.0),
                materials: null,
                ground_subdivisions: [50, 50],
                ground_mesh: null,
                camera: null,
                ambient: new Color3(0.2, 0.2, 0.2),
                lights: [],
                models: []
            },
            {
                scene: new Scene(this.engine),
                background_color: new Color4(0.05, 0.05, 0.12, 1.0),
                materials: null,
                ground_subdivisions: [50, 50],
                ground_mesh: null,
                camera: null,
                ambient: new Color3(0.12, 0.12, 0.15),
                lights: [],
                models: []
            },
            {
                scene: new Scene(this.engine),
                background_color: new Color4(0.12, 0.09, 0.07, 1.0),
                materials: null,
                ground_subdivisions: [50, 50],
                ground_mesh: null,
                camera: null,
                ambient: new Color3(0.18, 0.15, 0.12),
                lights: [],
                models: []
            }
        ];
        this.active_scene = 0;
        this.active_light = 0;
        this.shading_alg = 'gouraud';

        document.addEventListener('keydown', (event) => {
            this.moveActiveLight(event);
        });

        this.scenes.forEach((scene, idx) => {
            scene.materials = material_callback(scene.scene);
            scene.ground_mesh = ground_mesh_callback(scene.scene, scene.ground_subdivisions);
            this['createScene'+ idx](idx);
        });
    }

    createScene0(scene_idx) {
        let current_scene = this.scenes[scene_idx];
        let scene = current_scene.scene;
        let materials = current_scene.materials;
        let ground_mesh = current_scene.ground_mesh;

        // Set scene-wide / environment values
        scene.clearColor = current_scene.background_color;
        scene.ambientColor = current_scene.ambient;
        scene.useRightHandedSystem = true;

        // Create camera
        current_scene.camera = new UniversalCamera('camera', new Vector3(0.0, 1.8, 10.0), scene);
        current_scene.camera.setTarget(new Vector3(0.0, 1.8, 0.0));
        current_scene.camera.upVector = new Vector3(0.0, 1.0, 0.0);
        current_scene.camera.attachControl(this.canvas, true);
        current_scene.camera.fov = 35.0 * (Math.PI / 180);
        current_scene.camera.minZ = 0.1;
        current_scene.camera.maxZ = 100.0;

        // Create point light sources
        let light0 = new PointLight('light0', new Vector3(1.0, 1.0, 5.0), scene);
        light0.diffuse = new Color3(1.0, 1.0, 1.0);
        light0.specular = new Color3(1.0, 1.0, 1.0);
        current_scene.lights.push(light0);

        let light1 = new PointLight('light1', new Vector3(0.0, 3.0, 0.0), scene);
        light1.diffuse = new Color3(1.0, 1.0, 1.0);
        light1.specular = new Color3(1.0, 1.0, 1.0);
        current_scene.lights.push(light1);

        // Create ground mesh
        let white_texture = RawTexture.CreateRGBTexture(new Uint8Array([255, 255, 255]), 1, 1, scene);
        let ground_heightmap = new Texture(BASE_URL + 'heightmaps/default.png', scene);
        ground_mesh.scaling = new Vector3(20.0, 1.0, 20.0);
        ground_mesh.metadata = {
            mat_color: new Color3(0.10, 0.65, 0.15),
            mat_texture: white_texture,
            mat_specular: new Color3(0.0, 0.0, 0.0),
            mat_shininess: 1,
            texture_scale: new Vector2(1.0, 1.0),
            height_scalar: 1.0,
            heightmap: ground_heightmap
        }
        ground_mesh.material = materials['ground_' + this.shading_alg];
        
        // Create other models
        let sphere = CreateSphere('sphere', {segments: 32}, scene);
        sphere.position = new Vector3(1.0, 0.5, 3.0);
        sphere.metadata = {
            mat_color: new Color3(0.10, 0.35, 0.88),
            mat_texture: white_texture,
            mat_specular: new Color3(0.8, 0.8, 0.8),
            mat_shininess: 16,
            texture_scale: new Vector2(1.0, 1.0)
        }
        sphere.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(sphere);

        let box = CreateBox('box', {width: 2, height: 1, depth: 1}, scene);
        box.position = new Vector3(-1.0, 0.5, 2.0);
        box.metadata = {
            mat_color: new Color3(0.75, 0.15, 0.05),
            mat_texture: white_texture,
            mat_specular: new Color3(0.4, 0.4, 0.4),
            mat_shininess: 4,
            texture_scale: new Vector2(1.0, 1.0)
        }
        box.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(box);

        // Custom gem model
        let gem = createGemModel('gem', scene);
        gem.position = new Vector3(3.5, 0.2, 0.5);
        gem.metadata = {
            mat_color: new Color3(0.70, 0.20, 0.85),
            mat_texture: white_texture,
            mat_specular: new Color3(0.9, 0.9, 0.9),
            mat_shininess: 32,
            texture_scale: new Vector2(1.0, 1.0)
        }
        gem.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(gem);


        // Animation function - called before each frame gets rendered
        scene.onBeforeRenderObservable.add(() => {
            // update models and lights here (if needed)
            // ...

            // update uniforms in shader programs
            this.updateShaderUniforms(scene_idx, materials['illum_' + this.shading_alg]);
            this.updateShaderUniforms(scene_idx, materials['ground_' + this.shading_alg]);
        });
    }

    createScene1(scene_idx) {
        let current_scene = this.scenes[scene_idx];
        let scene = current_scene.scene;
        let materials = current_scene.materials;
        let ground_mesh = current_scene.ground_mesh;

        // Set scene-wide / environment values
        scene.clearColor = current_scene.background_color;
        scene.ambientColor = current_scene.ambient;
        scene.useRightHandedSystem = true;

        // Create camera
        current_scene.camera = new UniversalCamera('camera', new Vector3(0.0, 3.0, 12.0), scene);
        current_scene.camera.setTarget(new Vector3(0.0, 1.0, 0.0));
        current_scene.camera.upVector = new Vector3(0.0, 1.0, 0.0);
        current_scene.camera.attachControl(this.canvas, true);
        current_scene.camera.fov = 35.0 * (Math.PI / 180);
        current_scene.camera.minZ = 0.1;
        current_scene.camera.maxZ = 100.0;

        // Three colored point lights
        let light_setup = [
            {position: new Vector3(-4.0, 2.5, 4.0), color: new Color3(1.0, 0.2, 0.2)},
            {position: new Vector3( 0.0, 3.0, 5.0), color: new Color3(0.2, 1.0, 0.3)},
            {position: new Vector3( 4.0, 2.5, 4.0), color: new Color3(0.3, 0.4, 1.0)}
        ];
        light_setup.forEach((setup, i) => {
            let light = new PointLight('light' + i, setup.position, scene);
            light.diffuse = setup.color;
            light.specular = setup.color;
            current_scene.lights.push(light);
        });

        // Textures
        let white_texture = RawTexture.CreateRGBTexture(new Uint8Array([255, 255, 255]), 1, 1, scene);
        let checker_texture = createCheckerboardTexture(scene, 2, [235, 235, 235], [40, 40, 40]);
        let ground_heightmap = new Texture(BASE_URL + 'heightmaps/default.png', scene);

        // Checkered ground - texture only, no color tint
        ground_mesh.scaling = new Vector3(24.0, 1.0, 24.0);
        ground_mesh.metadata = {
            mat_color: new Color3(1.0, 1.0, 1.0),
            mat_texture: checker_texture,
            mat_specular: new Color3(0.25, 0.25, 0.25),
            mat_shininess: 8,
            texture_scale: new Vector2(12.0, 12.0),
            height_scalar: 0.0,
            heightmap: ground_heightmap
        }
        ground_mesh.material = materials['ground_' + this.shading_alg];

        // Colored only - plain white texture, shiny
        let sphere = CreateSphere('sphere', {segments: 32}, scene);
        sphere.position = new Vector3(-2.5, 1.0, 0.0);
        sphere.scaling = new Vector3(2.0, 2.0, 2.0);
        sphere.metadata = {
            mat_color: new Color3(0.85, 0.75, 0.15),
            mat_texture: white_texture,
            mat_specular: new Color3(1.0, 1.0, 1.0),
            mat_shininess: 64,
            texture_scale: new Vector2(1.0, 1.0)
        }
        sphere.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(sphere);

        // Textured only - white color so the texture shows through unchanged
        let box = CreateBox('box', {size: 2}, scene);
        box.position = new Vector3(0.5, 1.0, 0.0);
        box.metadata = {
            mat_color: new Color3(1.0, 1.0, 1.0),
            mat_texture: checker_texture,
            mat_specular: new Color3(0.3, 0.3, 0.3),
            mat_shininess: 8,
            texture_scale: new Vector2(2.0, 2.0)
        }
        box.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(box);

        // Colored AND textured, with non-uniform scaling
        let pillar = CreateBox('pillar', {size: 1}, scene);
        pillar.position = new Vector3(3.5, 1.5, 0.0);
        pillar.scaling = new Vector3(0.8, 3.0, 0.8);
        pillar.metadata = {
            mat_color: new Color3(0.35, 0.85, 0.80),
            mat_texture: checker_texture,
            mat_specular: new Color3(0.6, 0.6, 0.6),
            mat_shininess: 32,
            texture_scale: new Vector2(1.0, 3.0)
        }
        pillar.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(pillar);

        // Custom gem model - colored only, very shiny, in front of the others
        let gem = createGemModel('gem', scene);
        gem.position = new Vector3(-5, 0.75, 0.0);
        gem.metadata = {
            mat_color: new Color3(0.9, 0.9, 0.95),
            mat_texture: white_texture,
            mat_specular: new Color3(1.0, 1.0, 1.0),
            mat_shininess: 96,
            texture_scale: new Vector2(1.0, 1.0)
        }
        gem.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(gem);

        // Animation function - called before each frame gets rendered
        scene.onBeforeRenderObservable.add(() => {
            this.updateShaderUniforms(scene_idx, materials['illum_' + this.shading_alg]);
            this.updateShaderUniforms(scene_idx, materials['ground_' + this.shading_alg]);
        });
    }

    createScene2(scene_idx) {
        let current_scene = this.scenes[scene_idx];
        let scene = current_scene.scene;
        let materials = current_scene.materials;
        let ground_mesh = current_scene.ground_mesh;

        // Set scene-wide / environment values
        scene.clearColor = current_scene.background_color;
        scene.ambientColor = current_scene.ambient;
        scene.useRightHandedSystem = true;

        // Create camera
        current_scene.camera = new UniversalCamera('camera', new Vector3(0.0, 4.0, 14.0), scene);
        current_scene.camera.setTarget(new Vector3(0.0, 1.5, 0.0));
        current_scene.camera.upVector = new Vector3(0.0, 1.0, 0.0);
        current_scene.camera.attachControl(this.canvas, true);
        current_scene.camera.fov = 35.0 * (Math.PI / 180);
        current_scene.camera.minZ = 0.1;
        current_scene.camera.maxZ = 100.0;

        // Five point lights spread across the terrain
        let light_setup = [
            {position: new Vector3(-6.0, 3.0,  2.0), color: new Color3(1.0, 0.55, 0.15)},
            {position: new Vector3(-2.0, 2.0,  5.0), color: new Color3(0.9, 0.9, 0.7)},
            {position: new Vector3( 2.0, 4.0,  1.0), color: new Color3(0.4, 0.6, 1.0)},
            {position: new Vector3( 6.0, 2.5,  4.0), color: new Color3(1.0, 0.3, 0.6)},
            {position: new Vector3( 0.0, 6.0, -4.0), color: new Color3(0.5, 1.0, 0.5)}
        ];
        light_setup.forEach((setup, i) => {
            let light = new PointLight('light' + i, setup.position, scene);
            light.diffuse = setup.color;
            light.specular = setup.color;
            current_scene.lights.push(light);
        });

        // Textures
        let white_texture = RawTexture.CreateRGBTexture(new Uint8Array([255, 255, 255]), 1, 1, scene);
        let stripe_texture = createStripeTexture(scene, 2, [205, 170, 125], [120, 85, 55]);
        let checker_texture = createCheckerboardTexture(scene, 2, [200, 200, 210], [90, 90, 100]);
        let ground_heightmap = new Texture(BASE_URL + 'heightmaps/default.png', scene);

        // Displaced terrain, colored AND textured
        ground_mesh.scaling = new Vector3(30.0, 1.0, 30.0);
        ground_mesh.metadata = {
            mat_color: new Color3(0.55, 0.70, 0.45),
            mat_texture: checker_texture,
            mat_specular: new Color3(0.1, 0.1, 0.1),
            mat_shininess: 2,
            texture_scale: new Vector2(20.0, 20.0),
            height_scalar: 2.5,
            heightmap: ground_heightmap
        }
        ground_mesh.material = materials['ground_' + this.shading_alg];

        // A row of objects with different materials and non-uniform scaling
        let model_setup = [
            {name: 'wide_box',  type: 'box',    position: new Vector3(-5.0, 1.0, 2.0),
             scaling: new Vector3(3.0, 0.6, 1.2), color: new Color3(0.8, 0.2, 0.2),
             texture: white_texture,  specular: new Color3(0.5, 0.5, 0.5), shininess: 16,
             tex_scale: new Vector2(1.0, 1.0)},
            {name: 'tall_box',  type: 'box',    position: new Vector3(-2.5, 2.0, 1.0),
             scaling: new Vector3(0.9, 4.0, 0.9), color: new Color3(1.0, 1.0, 1.0),
             texture: stripe_texture, specular: new Color3(0.2, 0.2, 0.2), shininess: 4,
             tex_scale: new Vector2(1.0, 4.0)},
            {name: 'flat_ball', type: 'sphere', position: new Vector3(2.5, 1.2, 2.0),
             scaling: new Vector3(2.4, 1.0, 2.4), color: new Color3(0.4, 0.3, 0.9),
             texture: checker_texture, specular: new Color3(0.9, 0.9, 0.9), shininess: 48,
             tex_scale: new Vector2(3.0, 2.0)},
            {name: 'big_ball',  type: 'sphere', position: new Vector3(5.5, 1.6, 0.5),
             scaling: new Vector3(1.6, 1.6, 1.6), color: new Color3(0.95, 0.85, 0.35),
             texture: white_texture,  specular: new Color3(1.0, 1.0, 1.0), shininess: 96,
             tex_scale: new Vector2(1.0, 1.0)}
        ];
        model_setup.forEach((setup) => {
            let model = (setup.type === 'sphere')
                ? CreateSphere(setup.name, {segments: 32}, scene)
                : CreateBox(setup.name, {size: 1}, scene);
            model.position = setup.position;
            model.scaling = setup.scaling;
            model.metadata = {
                mat_color: setup.color,
                mat_texture: setup.texture,
                mat_specular: setup.specular,
                mat_shininess: setup.shininess,
                texture_scale: setup.tex_scale
            }
            model.material = materials['illum_' + this.shading_alg];
            current_scene.models.push(model);
        });

        // Custom gem model - colored AND textured, stretched tall (non-uniform scaling)
        let gem = createGemModel('gem', scene);
        gem.position = new Vector3(0.0, 2.5, 4.5);
        gem.scaling = new Vector3(1.0, 2.0, 1.0);
        gem.metadata = {
            mat_color: new Color3(0.3, 0.85, 0.6),
            mat_texture: stripe_texture,
            mat_specular: new Color3(0.8, 0.8, 0.8),
            mat_shininess: 24,
            texture_scale: new Vector2(8.0, 1.0)
        }
        gem.material = materials['illum_' + this.shading_alg];
        current_scene.models.push(gem);

        // Animation function - called before each frame gets rendered
        scene.onBeforeRenderObservable.add(() => {
            this.updateShaderUniforms(scene_idx, materials['illum_' + this.shading_alg]);
            this.updateShaderUniforms(scene_idx, materials['ground_' + this.shading_alg]);
        });
    }

    updateShaderUniforms(scene_idx, shader) {
        let current_scene = this.scenes[scene_idx];
        shader.setVector3('camera_position', current_scene.camera.position);
        shader.setColor3('ambient', current_scene.scene.ambientColor);
        shader.setInt('num_lights', current_scene.lights.length);
        let light_positions = [];
        let light_colors = [];
        current_scene.lights.forEach((light) => {
            light_positions.push(light.position.x, light.position.y, light.position.z);
            light_colors.push(light.diffuse);
        });
        shader.setArray3('light_positions', light_positions);
        shader.setColor3Array('light_colors', light_colors);
    }

    getActiveScene() {
        return this.scenes[this.active_scene].scene;
    }
    
    setActiveScene(idx) {
        this.active_scene = idx;
    }

    setShadingAlgorithm(algorithm) {
        this.shading_alg = algorithm;

        this.scenes.forEach((scene) => {
            let materials = scene.materials;
            let ground_mesh = scene.ground_mesh;

            ground_mesh.material = materials['ground_' + this.shading_alg];
            scene.models.forEach((model) => {
                model.material = materials['illum_' + this.shading_alg];
            });
        });
    }

    setHeightScale(scale) {
        this.scenes.forEach((scene) => {
            let ground_mesh = scene.ground_mesh;
            ground_mesh.metadata.height_scalar = scale;
        });
    }

    setActiveLight(idx) {
        this.active_light = idx;
    }

    moveActiveLight(event) {
        let light = this.scenes[this.active_scene].lights[this.active_light];
        if (light === undefined) {
            return;
        }
        switch (event.key.toLowerCase()) {
            case 'a': light.position.x -= LIGHT_MOVE_STEP; break;
            case 'd': light.position.x += LIGHT_MOVE_STEP; break;
            case 'f': light.position.y -= LIGHT_MOVE_STEP; break;
            case 'r': light.position.y += LIGHT_MOVE_STEP; break;
            case 'w': light.position.z -= LIGHT_MOVE_STEP; break;
            case 's': light.position.z += LIGHT_MOVE_STEP; break;
        }
    }
}

export { Renderer }

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";


/* =====================================================================
   1. SETTINGS - change these numbers and see what happens
   ===================================================================== */

const SETTINGS = {
    topSpeed: 240,          // km/h
    nitroSpeed: 310,        // km/h with nitro
    acceleration: 17,       // bigger = faster pick up
    steering: 1,            // 0.7 = slow, 1.4 = very sharp
    startTraffic: 6,        // cars at the beginning
    maxTraffic: 12,         // cars after some time
    curves: 1,              // 0 = straight road
    colours: ["#d4160f", "#f06a0a", "#e8e6e1", "#0c3d8f", "#0f5b46", "#17181b"]
};


/* =====================================================================
   2. BASIC SETUP
   ===================================================================== */

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia("(pointer: coarse)").matches;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.body.classList.toggle("touch", isTouch);

const LANE = 3.6;                       // width of one lane in metres
const LANES = [-LANE, 0, LANE];
const LOOP = 400;                       // roadside repeats after this many metres

const renderer = new THREE.WebGLRenderer({ canvas: $("game"), antialias: isTouch, powerPreference: "high-performance" });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.86;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color(0.80, 0.50, 0.36);
scene.fog = new THREE.FogExp2(FOG, 0.0023);

const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 3000);

// Sunlight: low, from the front left, so everything has a long shadow
const SUN = new THREE.Vector3(-0.62, 0.30, -0.72).normalize();
const sun = new THREE.DirectionalLight(0xffb478, 4.1);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 40, bottom: -26, near: 1, far: 220 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xa9b9e0, 0x4a3a2c, 0.35));

// Small repeatable random numbers
function randomMaker(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rnd = randomMaker(7);
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;


/* =====================================================================
   3. CURVED ROAD
   The road is really straight. Every material bends far things sideways
   and up or down, so it looks like a curved, hilly highway.
   ===================================================================== */

const bendAmount = { value: new THREE.Vector2() };

function bend(material, extra) {
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uBend = bendAmount;
        shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nuniform vec2 uBend;")
            .replace("#include <project_vertex>", `#include <project_vertex>
                float far_ = max(0.0, -mvPosition.z - 16.0);
                mvPosition.xy += uBend * far_ * far_;
                gl_Position = projectionMatrix * mvPosition;`);
        if (extra) extra(shader);
    };
    material.customProgramCacheKey = () => "bend" + (extra ? extra.toString().length + (extra.id || "") : "");
    return material;
}


/* =====================================================================
   4. SKY - painted once with a small shader
   ===================================================================== */

function makeSky() {
    const noise = `
        float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
            return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 7; i++) { s += a * vn(p); p = mat2(1.6,1.2,-1.2,1.6) * p; a *= .5; } return s; }`;

    const paint = new THREE.ShaderMaterial({
        depthTest: false,
        uniforms: { uSun: { value: SUN }, uFog: { value: FOG } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }",
        fragmentShader: `varying vec2 vUv; uniform vec3 uSun, uFog; ${noise}
            void main(){
                float az = (vUv.x - .5) * 6.2831853, el = vUv.y * vUv.y * 1.5708;
                vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
                float s = max(dot(d, uSun), 0.);
                float side = pow(max(dot(normalize(d.xz), normalize(uSun.xz)) * .5 + .5, 0.), 1.6);

                vec3 low  = mix(vec3(.62,.46,.48), vec3(1.25,.62,.27), side);
                vec3 mid  = mix(vec3(.40,.42,.56), vec3(.86,.60,.44), side);
                vec3 high = vec3(.115,.20,.38);
                vec3 col = mix(low, mid, smoothstep(.0, .24, d.y));
                col = mix(col, high, smoothstep(.10, .72, d.y));
                col += vec3(1.5,.62,.2) * pow(s, 14.) * .55 + vec3(2.2,1.2,.5) * pow(s, 160.);

                // two layers of clouds, seen on a flat ceiling
                vec2 p = d.xz / (d.y + .09);
                float warp = fbm(p * .7 + 3.);
                float c1 = smoothstep(.50, .80, fbm(p * vec2(.9,1.5) + warp * 1.5));
                float c2 = smoothstep(.52, .95, fbm(p * vec2(.35,2.1) + warp + 20.)) * .6;
                float thick = fbm(p * vec2(.9,1.5) + warp * 1.5 + uSun.xz * .16);
                vec3 lit = mix(vec3(.95,.60,.52), vec3(2.0,1.02,.50), pow(s, 2.5));
                vec3 shade = mix(vec3(.26,.27,.38), vec3(.62,.34,.28), pow(s, 2.));
                vec3 cloud = mix(lit, shade, smoothstep(.42, .72, thick));
                float fade = smoothstep(.015, .16, d.y);
                col = mix(col, cloud, clamp(c1 + c2, 0., 1.) * fade * .85);

                // hills far away
                vec2 a = vec2(cos(az), sin(az));
                float h1 = .020 + .085 * pow(fbm(a * 3.1 + 9.), 1.5) + .010 * fbm(a * 26.);
                float h2 = .006 + .050 * pow(fbm(a * 5.7 + 31.), 1.4) + .007 * fbm(a * 40.);
                col = mix(col, mix(low, vec3(.30,.27,.36), .52), smoothstep(.0014, -.0014, d.y - h1));
                col = mix(col, mix(low, vec3(.20,.18,.22), .60), smoothstep(.0014, -.0014, d.y - h2));
                col = mix(uFog, col, smoothstep(-.004, .030, d.y));
                gl_FragColor = vec4(col, 1.);
            }`
    });
    const target = new THREE.WebGLRenderTarget(4096, 1024, { type: THREE.HalfFloatType, depthBuffer: false });
    target.texture.wrapS = THREE.RepeatWrapping;
    const flat = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), paint);
    quad.frustumCulled = false;
    flat.add(quad);
    renderer.setRenderTarget(target);
    renderer.render(flat, new THREE.Camera());
    renderer.setRenderTarget(null);

    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false,
        uniforms: { map: { value: target.texture }, uSun: { value: SUN }, uFog: { value: FOG } },
        vertexShader: `varying vec3 vD; void main(){ vD = position;
            gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); }`,
        fragmentShader: `varying vec3 vD; uniform sampler2D map; uniform vec3 uSun, uFog;
            void main(){ vec3 d = normalize(vD);
                float u = atan(d.x, -d.z) / 6.2831853 + .5, el = asin(clamp(d.y, 0., 1.));
                vec3 c = d.y > 0. ? texture2D(map, vec2(u, sqrt(el / 1.5708)), 0.).rgb : uFog;
                c += vec3(24.,14.,6.) * smoothstep(.99984, .99994, dot(d, uSun));
                gl_FragColor = vec4(c, 1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`
    }));
    target.texture.generateMipmaps = false;
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    scene.add(dome);
}
makeSky();


/* =====================================================================
   5. TEXTURES - drawn with canvas, so there are no image files to load
   ===================================================================== */

function canvas(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    return c;
}
function texture(source, colour = true) {
    const t = new THREE.CanvasTexture(source);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = isTouch ? 4 : 16;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

// Fine grain, used on asphalt and grass
const grain = texture(canvas(512, 512, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
        const v = 128 + (rnd() - 0.5) * 120 + (rnd() < 0.05 ? 70 * rnd() : 0);
        img.data.set([v, v, v, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    g.globalAlpha = 0.5;
    g.drawImage(g.canvas, 0, 0, w, h, 1, 1, w, h);
}), false);

const ROAD_W = 14.4;                    // left -7.8 to right 6.6
const ROAD_L = 24;                      // metres in one texture
function paintRoad(rough) {
    return canvas(1024, 2048, (g, w, h) => {
        const m = w / ROAD_W, my = h / ROAD_L;
        const x = (metres) => (metres + 7.8) * m;
        g.fillStyle = rough ? "#f2f2f2" : "#434140";
        g.fillRect(0, 0, w, h);
        // patches of old and new asphalt
        for (let i = 0; i < 260; i++) {
            const r = 40 + rnd() * 160, px = rnd() * w, py = rnd() * h, dark = rnd() < 0.5;
            for (const oy of [-h, 0, h]) {
                const s = g.createRadialGradient(px, py + oy, 0, px, py + oy, r);
                s.addColorStop(0, dark ? "rgba(20,18,18,.09)" : "rgba(150,140,130,.07)");
                s.addColorStop(1, "rgba(0,0,0,0)");
                g.fillStyle = s; g.fillRect(px - r, py + oy - r, r * 2, r * 2);
            }
        }
        // dark, smooth tracks where tyres run
        for (const lane of LANES) for (const side of [-0.85, 0.85]) {
            const c = x(lane + side), s = g.createLinearGradient(c - 0.45 * m, 0, c + 0.45 * m, 0);
            s.addColorStop(0, "rgba(0,0,0,0)");
            s.addColorStop(0.5, rough ? "rgba(0,0,0,.34)" : "rgba(14,12,12,.30)");
            s.addColorStop(1, "rgba(0,0,0,0)");
            g.fillStyle = s; g.fillRect(c - 0.45 * m, 0, 0.9 * m, h);
        }
        // cracks filled with tar
        g.strokeStyle = rough ? "#777" : "rgba(18,16,16,.75)";
        for (let i = 0; i < 9; i++) {
            let cx = rnd() * w, cy = 200 + rnd() * (h - 500);
            g.lineWidth = 2 + rnd() * 4; g.beginPath(); g.moveTo(cx, cy);
            for (let k = 0; k < 14; k++) g.lineTo(cx += (rnd() - 0.5) * 40, cy += rnd() * 26);
            g.stroke();
        }
        // white and yellow paint
        const line = (from, metres, y0, y1, c) => {
            g.fillStyle = rough ? "#9a9a9a" : c;
            g.fillRect(x(from), y0 * my, metres * m, (y1 - y0) * my);
        };
        line(-5.72, 0.16, 0, ROAD_L, "#d9d4c8");
        line(5.56, 0.16, 0, ROAD_L, "#d99a2b");
        for (const lx of [-LANE / 2, LANE / 2]) for (const y of [0, 12]) line(lx - 0.07, 0.14, y + 3, y + 7.5, "#dcd7cc");
        // worn paint
        g.fillStyle = rough ? "rgba(242,242,242,.5)" : "rgba(67,65,64,.6)";
        for (let i = 0; i < 5200; i++) g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 5);
    });
}
const roadColour = texture(paintRoad(false));
const roadRough = texture(paintRoad(true), false);

const grassTexture = texture(canvas(1024, 1024, (g, w, h) => {
    g.fillStyle = "#4e5a2a"; g.fillRect(0, 0, w, h);
    const tones = ["#3c4a1c", "#5a6a2c", "#747036", "#2f3e1a", "#8a7c42", "#4d4420"];
    for (let i = 0; i < 900; i++) {
        const r = 20 + rnd() * 90, px = rnd() * w, py = rnd() * h;
        g.globalAlpha = 0.10; g.fillStyle = tones[(rnd() * 6) | 0];
        for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.beginPath(); g.arc(px + ox, py + oy, r, 0, 7); g.fill(); }
    }
    g.globalAlpha = 0.55; g.lineWidth = 1.6;
    for (let i = 0; i < 30000; i++) {
        const px = rnd() * w, py = rnd() * h;
        g.strokeStyle = tones[(rnd() * 5) | 0]; g.beginPath(); g.moveTo(px, py); g.lineTo(px + (rnd() - 0.5) * 9, py - 4 - rnd() * 10); g.stroke();
    }
}));

function paintTree(seed, tall) {
    const r = randomMaker(seed);
    const painted = canvas(512, 512, (g, w, h) => {
        const tips = [];
        const grow = (x, y, a, len, thick) => {
            const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
            g.strokeStyle = "#2c2119"; g.lineWidth = thick; g.lineCap = "round";
            g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
            if (thick < 5) tips.push([nx, ny]);
            if (thick < 1.6) return;
            const n = thick > 9 ? 3 : 2 + (r() < 0.45 ? 1 : 0);
            for (let i = 0; i < n; i++) grow(nx, ny, a + (i - (n - 1) / 2) * (tall ? 0.42 : 0.66) + (r() - 0.5) * 0.45, len * (0.70 + r() * 0.16), thick * 0.62);
        };
        grow(w / 2, h, -Math.PI / 2, tall ? 128 : 104, 17);
        for (const [pass, count, tone] of [[0, 60, [66, 26, 13]], [1, 46, [70, 32, 21]], [2, 24, [58, 40, 33]]]) {
            for (const [x, y] of tips) for (let i = 0; i < count; i++) {
                const d = 30 - pass * 5, a = r() * 6.28, q = Math.sqrt(r()) * d;
                const lx = x + Math.cos(a) * q - pass * 3, ly = y + Math.sin(a) * q * 0.8 - pass * 6;
                if (lx < 6 || lx > w - 6 || ly < 6) continue;
                g.fillStyle = `hsl(${tone[0] + r() * 16 - 8} ${tone[1] + r() * 12}% ${tone[2] * (0.7 + r() * 0.6)}%)`;
                g.beginPath(); g.ellipse(lx, ly, 1.5 + r() * 2.6, 1 + r() * 1.3, r() * 3.14, 0, 7); g.fill();
            }
        }
    });
    // give see-through pixels a leaf colour, so edges do not turn black
    const img = painted.getContext("2d").getImageData(0, 0, 512, 512).data, out = new Uint8Array(img.length);
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
        const a = (y * 512 + x) * 4, b = ((511 - y) * 512 + x) * 4, clear = img[a + 3] < 40;
        out[b] = clear ? 84 : img[a]; out[b + 1] = clear ? 80 : img[a + 1]; out[b + 2] = clear ? 40 : img[a + 2]; out[b + 3] = img[a + 3];
    }
    const t = new THREE.DataTexture(out, 512, 512);
    t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
}
const keepLeaves = `#include <map_fragment>
    { vec2 dx = dFdx(vMapUv) * 512., dy = dFdy(vMapUv) * 512.;
      diffuseColor.a *= 1. + max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))) * .42; }`;

const softShadow = texture(canvas(128, 256, (g, w, h) => {
    g.filter = "blur(13px)"; g.fillStyle = "#000"; g.fillRect(27, 27, w - 54, h - 54);
}), false);


/* =====================================================================
   6. ROAD, RAILS, TREES AND LIGHTS
   ===================================================================== */

// A long flat strip. More pieces near the camera, so it can bend smoothly.
function strip(x0, x1, y, cols = 1) {
    const zs = [];
    for (let z = 440; z > -1040; z -= z > 60 || z < -300 ? 20 : 6) zs.push(z);
    const pos = [], uv = [], idx = [];
    zs.forEach((z, i) => {
        for (let c = 0; c <= cols; c++) {
            pos.push(lerp(x0, x1, c / cols), y, z);
            uv.push(c / cols, -z);
            if (i && c) { const a = i * (cols + 1) + c, b = a - cols - 1; idx.push(b - 1, b, a, b - 1, a, a - 1); }
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}
function addDetail(scaleX, scaleY, power) {
    const f = (shader) => {
        shader.uniforms.uGrain = { value: grain };
        shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform sampler2D uGrain;")
            .replace("#include <map_fragment>", `#include <map_fragment>
                float gr = texture2D(uGrain, vMapUv * vec2(${scaleX.toFixed(2)}, ${scaleY.toFixed(2)})).r - .5;
                diffuseColor.rgb *= 1. + gr * ${power.toFixed(2)};`)
            .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
                roughnessFactor = clamp(roughnessFactor + gr * .25, .05, 1.);`);
    };
    f.id = scaleX + "/" + scaleY + "/" + power;
    return f;
}

const world = new THREE.Group();        // everything that moves with the road
const moving = [];                      // textures that scroll
scene.add(world);

function scrollMaterial(map, rough, metres, options, detail) {
    map = map.clone(); map.repeat.set(1, 1 / metres); moving.push([map, metres]);
    if (rough) { rough = rough.clone(); rough.repeat.set(1, 1 / metres); moving.push([rough, metres]); }
    return bend(new THREE.MeshStandardMaterial({ map, roughnessMap: rough || null, ...options }), detail);
}
function still(mesh, cast = false, receive = true) {
    mesh.frustumCulled = false; mesh.castShadow = cast; mesh.receiveShadow = receive;
    return mesh;
}

const asphalt = scrollMaterial(roadColour, roadRough, ROAD_L, { roughness: 0.97, envMapIntensity: 0.42 }, addDetail(7, 11.6, 0.75));
scene.add(still(new THREE.Mesh(strip(-7.8, 6.6, 0, 4), asphalt)));
// the other side of the highway is the same road, turned around
const otherSide = strip(8.6, 23, 0, 4);
{ const uv = otherSide.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
scene.add(still(new THREE.Mesh(otherSide, asphalt)));

// Dusty edge beside the road
const gravel = scrollMaterial(grain, null, 5, { color: 0x8a7a66, roughness: 1 }, null);
scene.add(still(new THREE.Mesh(strip(-10.4, -7.8, -0.02), gravel)), still(new THREE.Mesh(strip(23, 26, -0.02), gravel)));

// Fields with small hills. The height repeats every LOOP metres.
function field(side) {
    const near = side < 0 ? -10.2 : 25.8, cols = 26, rows = 148, pos = [], uv = [], idx = [];
    const w = (Math.PI * 2) / LOOP;
    for (let i = 0; i <= rows; i++) for (let c = 0; c <= cols; c++) {
        const out = Math.pow(c / cols, 2.1) * 420, x = near + side * out, z = 640 - i * 11.42857;
        const hill = smooth(out, 8, 120);
        const y = -0.05 - 0.9 * smooth(out, 0, 5) + hill * (5 + 4.5 * Math.sin(z * w * 2 + x * 0.021) + 3 * Math.sin(z * w * 5 - x * 0.04)) + smooth(out, 120, 420) * 22;
        pos.push(x, y, z); uv.push(x / 9, z / 10);
        if (i && c) { const a = i * (cols + 1) + c, b = a - cols - 1; side < 0 ? idx.push(b - 1, a, b, b - 1, a - 1, a) : idx.push(b - 1, b, a, b - 1, a, a - 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    return geo;
}
const grass = bend(new THREE.MeshStandardMaterial({ map: grassTexture, color: 0xb9d08c, roughness: 1, envMapIntensity: 0.6 }), addDetail(3.3, 3.3, 0.5));
for (const side of [-1, 1]) world.add(still(new THREE.Mesh(field(side), grass)));

// Pushes a flat outline along the road (rails and barriers)
function pushAlong(outline, x) {
    const zs = []; for (let z = 640; z >= -1000; z -= z > 60 || z < -300 ? 20 : 5) zs.push(z);
    const pos = [], idx = [], n = outline.length;
    // corners are doubled so edges stay sharp
    for (let k = 0; k + 1 < n; k++) zs.forEach((z, i) => {
        const [ax, ay] = outline[k], [bx, by] = outline[k + 1], q = pos.length / 3;
        pos.push(x + ax, ay, z, x + bx, by, z);
        if (i) idx.push(q - 2, q - 1, q + 1, q - 2, q + 1, q);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    return geo;
}
const steel = bend(new THREE.MeshStandardMaterial({ color: 0x9a9c9e, metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide }));
const concrete = bend(new THREE.MeshStandardMaterial({ color: 0x9b948a, roughness: 0.92, side: THREE.DoubleSide }));
const rail = [[0, .44], [.07, .48], [.08, .54], [.01, .59], [.01, .63], [.08, .68], [.07, .74], [0, .78]];
world.add(still(new THREE.Mesh(pushAlong(rail, -8.55), steel), true));
world.add(still(new THREE.Mesh(pushAlong(rail.map(([x, y]) => [-x, y]), 23.75), steel), true));
world.add(still(new THREE.Mesh(pushAlong([[-.62, 0], [-.60, .10], [-.30, .34], [-.17, .92], [-.13, .96], [.13, .96], [.17, .92], [.30, .34], [.60, .10], [.62, 0]], 7.6), concrete), true));

// Places copies of one shape again and again along the road
const dummy = new THREE.Object3D();
function repeat(geo, material, places, cast = true) {
    const mesh = new THREE.InstancedMesh(geo, material, places.length * 4);
    let n = 0;
    for (let k = -2; k < 2; k++) for (const p of places) {
        dummy.position.set(p.x, p.y || 0, p.z + k * LOOP + 200);
        dummy.rotation.set(0, p.r || 0, 0);
        dummy.scale.set(p.s || 1, p.sy || p.s || 1, p.s || 1);
        dummy.updateMatrix(); mesh.setMatrixAt(n, dummy.matrix);
        if (p.c) mesh.setColorAt(n, p.c);
        n++;
    }
    if (material.alphaTest) {
        mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ map: material.map, alphaTest: .4, side: THREE.DoubleSide });
        mesh.customDepthMaterial.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", keepLeaves); };
    }
    world.add(still(mesh, cast));
    return mesh;
}
const every = (step, make) => Array.from({ length: LOOP / step }, (_, i) => make(-i * step, i)).flat();
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

repeat(box(0.09, 0.8, 0.14, 0, 0.36, 0), steel, every(4, (z) => [{ x: -8.62, z }, { x: 23.82, z }]));

// Street lights in the middle
const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.13, 9.4, 10).translate(0, 5.5, 0),
    ...[-1, 1].flatMap((s) => [
        new THREE.CylinderGeometry(0.045, 0.06, 2.6, 8).rotateZ(s * -1.42).translate(s * 1.25, 10.3, 0),
        box(0.72, 0.09, 0.26, s * 2.75, 10.48, 0)])
]);
repeat(pole, steel, every(50, (z) => ({ x: 7.6, z })));
const lamp = bend(new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 4.6, 2.4) }));
repeat(mergeGeometries([-1, 1].map((s) => box(0.5, 0.03, 0.18, s * 2.75, 10.42, 0))), lamp, every(50, (z) => ({ x: 7.6, z })), false);

// Small reflectors on the rail
repeat(box(0.05, 0.10, 0.02, 0, 0.86, 0), bend(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.1, 0.25) })), every(20, (z) => ({ x: -8.55, z })), false);

// Big road sign over the road
{
    const parts = [new THREE.CylinderGeometry(.17, .2, 7.6, 12).translate(-9.3, 3.8, 0), new THREE.CylinderGeometry(.17, .2, 6.7, 12).translate(7.6, 4.3, 0)];
    for (const y of [6.7, 7.5]) for (const z of [-.3, .3]) parts.push(box(17, .09, .09, -.85, y, z));
    for (let x = -9; x <= 7; x += 1) parts.push(box(.05, 1.12, .05).rotateZ(x % 2 ? .82 : -.82).translate(x + .3, 7.1, .3));
    parts.push(box(6.4, 2.4, .04, -2.4, 7.1, .40));
    repeat(mergeGeometries(parts), steel, [{ x: 0, z: -190 }]);
    const sign = texture(canvas(1024, 384, (g, w, h) => {
        g.fillStyle = "#0b5a3a"; g.fillRect(0, 0, w, h);
        g.strokeStyle = "#f2efe6"; g.lineWidth = 9; g.beginPath(); g.roundRect(15, 15, w - 30, h - 30, 26); g.stroke();
        g.fillStyle = "#f2efe6"; g.font = "600 88px Saira, Arial, sans-serif"; g.textBaseline = "middle";
        [["City Centre", "5"], ["Airport", "18"], ["Sea Road", "42"]].forEach(([a, b], i) => {
            g.textAlign = "left"; g.fillText(a, 70, 88 + i * 104); g.textAlign = "right"; g.fillText(b, w - 70, 88 + i * 104);
        });
    }));
    repeat(new THREE.PlaneGeometry(6.4, 2.4), bend(new THREE.MeshStandardMaterial({ map: sign, roughness: .45, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: .22 })), [{ x: -2.4, y: 7.1, z: -189.55 }]);
}

// Trees and bushes: crossed cards with painted leaves
function cards(n) {
    const list = [];
    for (let i = 0; i < n; i++) list.push(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY((i / n) * Math.PI));
    const geo = mergeGeometries(list), nor = geo.attributes.normal, pos = geo.attributes.position;
    // round normals make flat cards look full
    for (let i = 0; i < nor.count; i++) { const v = new THREE.Vector3(pos.getX(i), (pos.getY(i) - .45) * .8 + .35, pos.getZ(i)).normalize(); nor.setXYZ(i, v.x, v.y, v.z); }
    return geo;
}
function treeMaterial(seed, tall) {
    const map = paintTree(seed, tall);
    const f = (shader) => {
        shader.fragmentShader = shader.fragmentShader
            .replace("#include <map_fragment>", keepLeaves + `
                // hide cards that are seen from the side
                vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
                if (abs(dot(face, normalize(vViewPosition))) < .22) discard;`)
            .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
            .replace("#include <opaque_fragment>", `
                outgoingLight += diffuseColor.rgb * vec3(1.5,.85,.32) * .55;
                #include <opaque_fragment>`);
    };
    f.id = "tree";
    return bend(new THREE.MeshStandardMaterial({ map, alphaTest: .45, side: THREE.DoubleSide, roughness: 1, envMapIntensity: .55 }), f);
}
const treeShape = cards(3);
const tint = () => new THREE.Color().setHSL(0.10 + rnd() * 0.13, 0.35, 0.62 + rnd() * 0.25);
const treeKinds = [[3, false], [11, true], [24, false]].map(([s, t]) => treeMaterial(s, t));
treeKinds.forEach((m, kind) => {
    const list = [];
    const put = (side, out, size) => {
        const x = side < 0 ? -10.2 - out : 25.8 + out;
        list.push({ x, y: -0.9 + smooth(out, 8, 120) * 3, z: -rnd() * LOOP, r: rnd() * 3.14, s: size, sy: size * (0.9 + rnd() * 0.35), c: tint() });
    };
    for (let i = 0; i < 13; i++) for (const side of [-1, 1]) put(side, 5 + rnd() * 10, 6.5 + rnd() * 4.5);
    for (let i = 0; i < 40; i++) for (const side of [-1, 1]) put(side, 14 + Math.pow(rnd(), 1.5) * 130, 7 + rnd() * 7);
    repeat(treeShape, m, list);
});
{
    const list = [];
    for (let i = 0; i < 150; i++) { const left = rnd() < .6, out = 1.4 + rnd() * rnd() * 22; list.push({ x: left ? -10.2 - out : 25.8 + out, y: -.95, z: -rnd() * LOOP, r: rnd() * 3, s: 1.1 + rnd() * 1.8, sy: .7 + rnd() * 1.1, c: tint() }); }
    const m = treeMaterial(50, false);
    m.map.repeat.set(.8, .62); m.map.offset.set(.1, .32);
    repeat(treeShape, m, list, false);
}


/* =====================================================================
   7. TRAFFIC - every vehicle is built from smooth curves
   ===================================================================== */

// Smooth line through points [[z, value], ...]
function curve(points) {
    return (z) => {
        if (z <= points[0][0]) return points[0][1];
        for (let i = 1; i < points.length; i++) if (z <= points[i][0]) {
            const [a, va] = points[i - 1], [b, vb] = points[i], t = (z - a) / (b - a);
            const m0 = i > 1 ? (vb - points[i - 2][1]) / (b - points[i - 2][0]) : (vb - va) / (b - a);
            const m1 = i + 1 < points.length ? (points[i + 1][1] - va) / (points[i + 1][0] - a) : (vb - va) / (b - a);
            const t2 = t * t, t3 = t2 * t, d = b - a;
            return (2 * t3 - 3 * t2 + 1) * va + (t3 - 2 * t2 + t) * m0 * d + (3 * t2 - 2 * t3) * vb + (t3 - t2) * m1 * d;
        }
        return points[points.length - 1][1];
    };
}

// A rounded shell. The vehicle front is at -z and the back at +z.
class Shell {
    constructor({ front, back, top, bottom, width, n = 5, round = 0.3, lean = 0 }) {
        Object.assign(this, { front, back, top, bottom, width, n, round, lean });
    }
    size(z) {
        const t = this.top(z), b = this.bottom(z);
        return { c: (t + b) / 2, h: Math.max((t - b) / 2, 0.001), w: this.width(z) };
    }
    narrow(q) { return 1 - this.lean * Math.max(0, q + 0.2); }
    sideX(z, y) { const { c, h, w } = this.size(z), q = clamp((y - c) / h, -1, 1); return w * Math.pow(1 - Math.pow(Math.abs(q), this.n), 1 / this.n) * this.narrow(q); }
    topY(x, z) { const { c, h, w } = this.size(z), q = clamp(Math.abs(x) / (w * this.narrow(.9)), 0, 1); return c + h * Math.pow(1 - Math.pow(q, this.n), 1 / this.n); }
    endZ(x, y, dir) {
        const z = dir > 0 ? this.back - this.round : this.front + this.round, { c, h, w } = this.size(z), q = (y - c) / h;
        const k = clamp(Math.pow(Math.pow(Math.abs(x) / (w * this.narrow(q)), this.n) + Math.pow(Math.abs(q), this.n), 1 / this.n), 0, 1);
        return z + dir * this.round * Math.pow(1 - Math.pow(k, 2.6), 1 / 2.6);
    }
    geometry(steps = 40, around = 40, ends = true) {
        const rings = [], r = this.round;
        const cap = (dir) => { for (let i = 1; i <= 9; i++) { const k = Math.pow(1 - i / 9, 0.55); rings.push([dir, k]); } };
        const list = [];
        if (ends) for (let i = 9; i >= 1; i--) list.push([this.front + r, Math.pow(1 - i / 9, 0.55), -1]);
        const a = ends ? this.front + r : this.front, b = ends ? this.back - r : this.back;
        for (let i = 0; i <= steps; i++) list.push([lerp(a, b, i / steps), 1, 0]);
        if (ends) for (let i = 1; i <= 9; i++) list.push([this.back - r, Math.pow(1 - i / 9, 0.55), 1]);
        const pos = [], idx = [];
        list.forEach(([z, k, dir], i) => {
            const { c, h, w } = this.size(z), zz = z + dir * r * Math.pow(1 - Math.pow(k, 2.6), 1 / 2.6);
            for (let j = 0; j <= around; j++) {
                const an = (j / around) * Math.PI * 2, co = Math.cos(an), si = Math.sin(an), e = 2 / this.n;
                const q = Math.sign(si) * Math.pow(Math.abs(si), e);
                pos.push(Math.sign(co) * Math.pow(Math.abs(co), e) * w * k * this.narrow(q), c + q * h * k, zz);
                if (i && j) { const m = i * (around + 1) + j, p = m - around - 1; idx.push(p - 1, p, m, p - 1, m, m - 1); }
            }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx); geo.computeVertexNormals();
        return geo;
    }
}

// Makes a small curved piece from a function (u, v) -> [x, y, z]
function patch(f, a = 10, b = 6, flip = false) {
    const pos = [], idx = [];
    for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) {
        pos.push(...f(i / a, j / b));
        if (i && j) { const m = i * (b + 1) + j, p = m - b - 1; flip ? idx.push(p - 1, m, p, p - 1, m - 1, m) : idx.push(p - 1, p, m, p - 1, m, m - 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    return geo;
}
const onSide = (s, z0, z1, lo, hi, off = .006, a = 12, b = 5) => [-1, 1].map((d) => patch((u, v) => {
    const z = lerp(z0, z1, u), y = lerp(typeof lo === "function" ? lo(z) : lo, typeof hi === "function" ? hi(z) : hi, v);
    return [d * (s.sideX(z, y) + off), y, z];
}, a, b, d > 0));
const onEnd = (s, dir, x0, x1, y0, y1, off = .008) => patch((u, v) => {
    const x = lerp(x0, x1, u), y = lerp(y0, y1, v); return [x, y, s.endZ(x, y, dir) + dir * off];
}, 12, 5, dir < 0);
const both = (f) => [f(1), f(-1)];
const onTop = (s, z0, z1, half, off = .008) => patch((u, v) => {
    const z = lerp(z0, z1, u), x = lerp(-1, 1, v) * half(z) ; return [x, s.topY(x, z) + off, z + 0];
}, 10, 12, false);

function wheelGeometry(r, w) {
    const tyre = new THREE.LatheGeometry([[r * .62, -w / 2], [r * .93, -w / 2], [r, -w * .36], [r, w * .36], [r * .93, w / 2], [r * .62, w / 2]].map((p) => new THREE.Vector2(...p)), 28).rotateZ(Math.PI / 2);
    const rim = [new THREE.CylinderGeometry(r * .13, r * .13, w * .95, 12).rotateZ(Math.PI / 2)];
    for (let i = 0; i < 10; i++) rim.push(new THREE.BoxGeometry(w * .86, r * .56, r * .10).translate(0, r * .36, 0).rotateX((i / 10) * Math.PI * 2).toNonIndexed());
    rim[0] = rim[0].toNonIndexed();
    rim.push(new THREE.TorusGeometry(r * .63, r * .04, 6, 28).rotateY(Math.PI / 2).translate(w * .46, 0, 0).toNonIndexed(), new THREE.TorusGeometry(r * .63, r * .04, 6, 28).rotateY(Math.PI / 2).translate(-w * .46, 0, 0).toNonIndexed());
    return { tyre, rim: mergeGeometries(rim), back: new THREE.CylinderGeometry(r * .62, r * .62, w * .5, 20).rotateZ(Math.PI / 2) };
}

const glassMat = bend(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x0a0c0f, roughness: .06, metalness: .3, envMapIntensity: 1.15 }));
const blackMat = bend(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x0d0d0e, roughness: .6 }));
const chromeMat = bend(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xc9ccd0, roughness: .22, metalness: 1 }));
const redMat = bend(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x6a0403, roughness: .2, emissive: 0xff0000, emissiveIntensity: 1.0 }));
const whiteMat = bend(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xffffff, roughness: .2, emissive: 0xfff0d8, emissiveIntensity: 5 }));
const plateMat = bend(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xe9e4d6, roughness: .5 }));
const tyreMat = bend(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: .88 }));

// Cuts round holes in the body for the wheels
function paintFor(wheels, r) {
    const [a, b] = wheels, f = (shader) => {
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vOwn;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvOwn = position;");
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vOwn;").replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
            if (abs(vOwn.x) > .45) { float y = vOwn.y - ${r.toFixed(3)}, z1 = vOwn.z - (${a.toFixed(3)}), z2 = vOwn.z - (${b.toFixed(3)});
                if (min(z1*z1, z2*z2) + y*y < ${((r * 1.17) ** 2).toFixed(4)}) discard; }`);
    };
    f.id = [a, b, r].join();
    return bend(new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: .35, roughness: .38, clearcoat: 1, clearcoatRoughness: .06, side: THREE.DoubleSide }), f);
}

function buildCar(o) {
    const body = new Shell(o.body), cab = new Shell({ n: 4.2, round: .05, lean: .17, ...o.cab });
    const L = body.back, F = body.front, r = o.wheelR;
    const roofZ = o.roof, belt = o.belt, edge = (z) => cab.top(z) - .075;
    const parts = { paint: [body.geometry(56, 48), cab.geometry(44, 40, false)], glass: [], black: [], chrome: [], red: [], white: [], plate: [] };
    const half = (z) => cab.width(z) * .80;
    parts.glass.push(onTop(cab, o.windscreen[0], o.windscreen[1], half), onTop(cab, o.rearGlass[0], o.rearGlass[1], half));
    const low = (z) => Math.max(belt + .03, body.topY(.7, z) + .02);
    for (const [z0, z1] of o.sideGlass) parts.glass.push(...onSide(cab, z0, z1, low, (z) => Math.max(low(z) + .001, Math.min(edge(z), o.glassTop))));
    // dark lower body, door lines and handles
    const sill = body.bottom(0) + .17;
    parts.black.push(...onSide(body, o.wheels[0] + r * 1.2, o.wheels[1] - r * 1.2, sill - .13, sill, .012));
    for (const z of o.doors) parts.black.push(...onSide(body, z - .006, z + .006, sill, belt - .06, .003, 1, 12));
    for (const z of o.doors.slice(1)) parts.chrome.push(...onSide(body, z - .30, z - .10, belt - .20, belt - .165, .022, 4, 2));
    // back
    const t = o.tail, w = body.width(L - .4);
    parts.red.push(...both((s) => onEnd(body, 1, s > 0 ? w * t.in : -w * .94, s > 0 ? w * .94 : -w * t.in, t.y - t.h, t.y + t.h)));
    if (t.bar) parts.red.push(onEnd(body, 1, -w * t.in, w * t.in, t.y - .018, t.y + .018));
    else parts.chrome.push(onEnd(body, 1, -w * t.in * .9, w * t.in * .9, t.y - .02, t.y + .015));
    parts.plate.push(onEnd(body, 1, -.26, .26, t.y - .27, t.y - .15, .012));
    parts.black.push(onEnd(body, 1, -.30, .30, t.y - .30, t.y - .12, .007), onEnd(body, 1, -w * .86, w * .86, body.bottom(0) + .06, body.bottom(0) + .24, .012));
    parts.chrome.push(...both((s) => new THREE.CylinderGeometry(.045, .045, .14, 14).rotateX(Math.PI / 2).translate(s * w * .62, body.bottom(0) + .10, L - .075)));
    parts.red.push(patch((u, v) => { const x = lerp(-.16, .16, u); return [x, lerp(0, .025, v) + cab.topY(0, o.rearGlass[0] - .02) - .015, o.rearGlass[0] + .015]; }, 2, 1));
    // front
    parts.white.push(...both((s) => onEnd(body, -1, s > 0 ? w * .55 : -w * .92, s > 0 ? w * .92 : -w * .55, o.lamp - .05, o.lamp + .045)));
    parts.black.push(onEnd(body, -1, -w * .50, w * .50, o.lamp - .16, o.lamp + .03), onEnd(body, -1, -w * .8, w * .8, body.bottom(0) + .05, body.bottom(0) + .19));
    parts.plate.push(onEnd(body, -1, -.25, .25, o.lamp - .28, o.lamp - .17, .02));
    // mirrors, floor and the dark space behind wheels
    for (const s of [-1, 1]) {
        const mz = o.windscreen[1] - .05 - (o.windscreen[1] - o.windscreen[0]) * .42;
        parts.paint.push(new THREE.SphereGeometry(1, 14, 10).scale(.12, .075, .07).translate(s * (body.width(0) + .11), belt + .11, mz));
        parts.black.push(new THREE.CylinderGeometry(.018, .025, .16, 6).rotateZ(1.2 * s).translate(s * (body.width(0) + .01), belt + .06, mz));
    }
    parts.black.push(box(body.width(0) * 1.72, .22, (L - F) * .9, 0, body.bottom(0) + .16, (L + F) / 2));
    for (const z of o.wheels) parts.black.push(new THREE.CylinderGeometry(r * 1.17, r * 1.17, body.width(0) * 1.9, 24, 1, false).rotateZ(Math.PI / 2).scale(.86, 1, 1).translate(0, r, z).toNonIndexed());
    return { parts, wheels: o.wheels, r, track: o.track, half: [body.width(0) + .03, (L - F) / 2] };
}

const sedan = buildCar({
    wheelR: .33, wheels: [-1.42, 1.38], track: .80, belt: .93, glassTop: 1.37, lamp: .68,
    body: { front: -2.32, back: 2.32, n: 5, round: .34, width: curve([[-2.3, .80], [-1.7, .89], [0, .91], [1.6, .90], [2.3, .82]]), bottom: curve([[-2.3, .30], [-1.7, .20], [1.7, .20], [2.3, .32]]), top: curve([[-2.3, .74], [-1.9, .84], [-1.0, .97], [0, .99], [1.2, 1.03], [1.9, 1.05], [2.3, .98]]) },
    cab: { front: -1.05, back: 1.75, width: curve([[-1.05, .78], [-.2, .80], [.8, .79], [1.75, .72]]), bottom: () => .6, top: curve([[-1.05, .93], [-.62, 1.17], [-.12, 1.40], [.35, 1.455], [.85, 1.42], [1.30, 1.24], [1.75, 1.01]]) },
    windscreen: [-.92, -.14], rearGlass: [.92, 1.58], sideGlass: [[-.62, .27], [.33, 1.18]], doors: [-.72, .30, 1.04], roof: .4,
    tail: { y: .84, h: .075, in: .46, bar: false }
});
const suv = buildCar({
    wheelR: .38, wheels: [-1.40, 1.36], track: .82, belt: 1.08, glassTop: 1.60, lamp: .86,
    body: { front: -2.22, back: 2.22, n: 6, round: .28, width: curve([[-2.2, .84], [-1.6, .93], [0, .945], [1.6, .94], [2.2, .88]]), bottom: curve([[-2.2, .38], [-1.6, .27], [1.7, .27], [2.2, .38]]), top: curve([[-2.2, .96], [-1.8, 1.05], [-.95, 1.13], [0, 1.15], [1.4, 1.18], [2.2, 1.16]]) },
    cab: { front: -1.02, back: 2.12, width: curve([[-1.02, .82], [-.2, .85], [1.2, .84], [2.12, .78]]), bottom: () => .7, top: curve([[-1.02, 1.08], [-.62, 1.36], [-.20, 1.60], [.3, 1.70], [1.2, 1.70], [1.72, 1.62], [1.95, 1.40], [2.12, 1.10]]) },
    windscreen: [-.90, -.22], rearGlass: [1.74, 2.07], sideGlass: [[-.60, .28], [.34, 1.12], [1.18, 1.72]], doors: [-.70, .31, 1.12], roof: .4,
    tail: { y: .98, h: .10, in: .60, bar: true }
});
const hatch = buildCar({
    wheelR: .31, wheels: [-1.24, 1.22], track: .76, belt: .96, glassTop: 1.42, lamp: .74,
    body: { front: -1.96, back: 1.92, n: 5, round: .32, width: curve([[-1.9, .76], [-1.4, .85], [0, .865], [1.4, .86], [1.9, .80]]), bottom: curve([[-1.9, .30], [-1.4, .20], [1.5, .20], [1.9, .32]]), top: curve([[-1.9, .80], [-1.6, .91], [-.95, 1.01], [0, 1.02], [1.2, 1.06], [1.9, 1.05]]) },
    cab: { front: -1.05, back: 1.84, width: curve([[-1.05, .75], [-.2, .775], [1, .765], [1.84, .70]]), bottom: () => .6, top: curve([[-1.05, .96], [-.62, 1.22], [-.18, 1.43], [.3, 1.51], [1.0, 1.48], [1.42, 1.38], [1.66, 1.20], [1.84, .98]]) },
    windscreen: [-.94, -.20], rearGlass: [1.44, 1.78], sideGlass: [[-.60, .22], [.28, 1.05]], doors: [-.70, .25, 1.0], roof: .3,
    tail: { y: .90, h: .11, in: .62, bar: false }
});

function buildTruck() {
    const cab = new Shell({ front: -4.3, back: -2.35, n: 8, round: .22, width: () => 1.16, bottom: () => .55, top: curve([[-4.3, 2.55], [-3.7, 2.78], [-2.35, 2.82]]) });
    const load = new Shell({ front: -2.2, back: 4.3, n: 26, round: .04, width: () => 1.24, bottom: () => 1.0, top: () => 3.55 });
    const parts = { paint: [cab.geometry(16, 40)], load: [load.geometry(12, 72)], glass: [], black: [], chrome: [], red: [], white: [], plate: [] };
    parts.glass.push(onEnd(cab, -1, -.98, .98, 1.72, 2.42), ...onSide(cab, -3.85, -2.95, 1.70, 2.35));
    parts.white.push(...both((s) => onEnd(cab, -1, s > 0 ? .62 : -1.0, s > 0 ? 1.0 : -.62, .92, 1.08)));
    parts.black.push(onEnd(cab, -1, -.9, .9, 1.16, 1.58), box(1.9, .26, 8.2, 0, .82, .1), box(2.3, .12, .10, 0, .52, 4.18), box(.08, .36, .08, -.7, .72, 4.15), box(.08, .36, .08, .7, .72, 4.15));
    for (const z of [-3.35, 1.7, 2.85]) parts.black.push(new THREE.CylinderGeometry(.6, .6, 2.1, 24).rotateZ(Math.PI / 2).translate(0, .56, z).toNonIndexed());
    for (const s of [-1, 1]) {
        parts.black.push(box(.62, .55, .02, s * .88, .44, 3.52), box(.10, .52, .10, s * 1.36, 2.0, -3.95));
        parts.black.push(...[1, 2].map((k) => box(.035, 2.2, .03, s * .28 * k, 2.25, 4.31)));
        parts.red.push(box(.34, .13, .05, s * .95, .86, 4.27), box(.14, .05, .03, s * 1.08, 3.44, 4.31), ...[0, 1, 2, 3].map((k) => box(.24, .055, .012, s * (.2 + k * .27), 1.12, 4.31)));
        for (let k = 0; k < 9; k++) parts.plate.push(box(.012, .05, .3, s * 1.245, 1.16, -1.8 + k * .7));
        parts.chrome.push(new THREE.CylinderGeometry(.3, .3, 1.25, 20).rotateX(Math.PI / 2).translate(s * .92, .72, -1.15));
        for (const y of [1.5, 2.2, 2.9]) parts.chrome.push(box(.14, .05, .05, s * 1.12, y, 4.31));
    }
    parts.black.push(box(.02, 2.42, .012, 0, 2.28, 4.305));
    parts.plate.push(box(.5, .12, .02, 0, .8, 4.24));
    return { parts, wheels: [-3.35, 1.7, 2.85], r: .5, track: 1.02, half: [1.27, 4.32], big: true };
}
function buildBus() {
    const b = new Shell({ front: -5.4, back: 5.4, n: 9, round: .26, width: () => 1.25, bottom: () => .36, top: curve([[-5.4, 3.02], [-4.8, 3.16], [4.9, 3.16], [5.4, 3.06]]) });
    const parts = { paint: [b.geometry(40, 56), box(1.7, .24, 3.2, 0, 3.24, .6)], glass: [], black: [], chrome: [], red: [], white: [], plate: [] };
    parts.glass.push(onEnd(b, -1, -1.1, 1.1, 1.30, 2.72), onEnd(b, 1, -.98, .98, 1.72, 2.66));
    for (let k = 0; k < 6; k++) parts.glass.push(...onSide(b, -4.7 + k * 1.6, -3.2 + k * 1.6, 1.55, 2.64));
    parts.black.push(...onSide(b, -4.9, 4.95, 1.49, 2.70, .003), onEnd(b, 1, -1.06, 1.06, .46, .74), ...[0, 1, 2, 3, 4].map((k) => onEnd(b, 1, -.55, .55, 1.12 + k * .08, 1.15 + k * .08)), box(2.1, .3, 10, 0, .5, 0));
    parts.red.push(...both((s) => onEnd(b, 1, s > 0 ? .93 : -1.14, s > 0 ? 1.14 : -.93, .86, 1.44)), onEnd(b, 1, -.35, .35, 2.80, 2.85));
    parts.white.push(...both((s) => onEnd(b, -1, s > 0 ? .66 : -1.08, s > 0 ? 1.08 : -.66, .74, .92)));
    parts.plate.push(onEnd(b, 1, -.26, .26, .84, .97));
    for (const z of [-3.6, 2.9]) parts.black.push(new THREE.CylinderGeometry(.58, .58, 2.2, 24).rotateZ(Math.PI / 2).translate(0, .5, z).toNonIndexed());
    for (const s of [-1, 1]) parts.black.push(box(.10, .42, .14, s * 1.44, 2.2, -5.35));
    return { parts, wheels: [-3.6, 2.9], r: .5, track: 1.06, half: [1.28, 5.42], big: true };
}

const COUNT = 26;
const paints = ["#d9d7d2", "#e9e7e2", "#8b8f94", "#22252a", "#6d1614", "#1c3557", "#b8b2a4", "#3c4a43", "#7f8c99"].map((c) => new THREE.Color(c));
const bright = ["#d9a21b", "#e0ddd5", "#1e5aa0", "#a92a1d", "#2f7d5a"].map((c) => new THREE.Color(c));
const kinds = [sedan, suv, hatch, buildTruck(), buildBus()].map((kind) => {
    const list = (g) => mergeGeometries(g.map((x) => { const y = x.index ? x.toNonIndexed() : x; y.deleteAttribute("uv"); return y; }));
    const mats = { paint: paintFor([kind.wheels[0], kind.wheels[kind.wheels.length - 1]], kind.r), load: bend(new THREE.MeshStandardMaterial({ color: 0xd2cec4, roughness: .55, metalness: .1 })), glass: glassMat, black: blackMat, chrome: chromeMat, red: redMat, white: whiteMat, plate: plateMat };
    kind.meshes = Object.entries(kind.parts).filter(([, g]) => g.length).map(([name, g]) => {
        const mesh = still(new THREE.InstancedMesh(list(g), mats[name], COUNT), name === "paint" || name === "load" || name === "black");
        if (name === "paint") for (let i = 0; i < COUNT; i++) mesh.setColorAt(i, paints[0]);
        mesh.userData.name = name; mesh.count = 0; scene.add(mesh);
        return mesh;
    });
    const wg = wheelGeometry(kind.r, kind.big ? .30 : .22);
    kind.wheelMeshes = [[wg.tyre, tyreMat], [wg.rim, chromeMat], [wg.back, blackMat]].map(([g, m]) => { const mesh = still(new THREE.InstancedMesh(g, m, COUNT * 6)); mesh.count = 0; scene.add(mesh); return mesh; });
    return kind;
});
const blob = still(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), bend(new THREE.MeshBasicMaterial({ map: softShadow, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })), COUNT + 1), false, false);
blob.renderOrder = 1; scene.add(blob);

let cars = [], others = [];
const roll = () => { const r = Math.random(); return r < .36 ? 0 : r < .60 ? 1 : r < .80 ? 2 : r < .92 ? 3 : 4; };
function dress(car) {
    car.kind = roll();
    const set = car.kind > 2 ? bright : paints;
    car.colour = set[(Math.random() * set.length) | 0];
    car.speed = car.kind > 2 ? 17 + Math.random() * 5 : 21 + Math.random() * 11;
    car.passed = false; car.near = 9; car.turn = 0; car.wait = 2 + Math.random() * 6; car.shift = 0;
    return car;
}
function place(car, z) {
    dress(car);
    for (let tries = 0; tries < 30; tries++) {
        car.lane = (Math.random() * 3) | 0; car.z = z - tries * 9;
        const close = cars.filter((c) => c !== car && Math.abs(c.z - car.z) < 26);
        if (!close.some((c) => c.lane === car.lane) && close.length < 2) break;
    }
    car.x = LANES[car.lane];
    return car;
}
const mat = new THREE.Matrix4(), spin = new THREE.Matrix4(), off = new THREE.Matrix4();
function drawTraffic() {
    for (const k of kinds) { k.meshes.forEach((m) => (m.count = 0)); k.wheelMeshes.forEach((m) => (m.count = 0)); }
    let b = 1;
    for (const car of [...cars, ...others]) {
        const k = kinds[car.kind];
        dummy.position.set(car.x, 0, car.z); dummy.rotation.set(0, (car.oncoming ? Math.PI : 0) - (car.shift || 0) * .03, 0); dummy.scale.set(1, 1, 1);
        dummy.updateMatrix(); mat.copy(dummy.matrix);
        for (const m of k.meshes) { if (m.userData.name === "paint") m.setColorAt(m.count, car.colour); m.setMatrixAt(m.count++, mat); }
        spin.makeRotationX(-car.roll);
        for (const z of k.wheels) for (const s of [-1, 1]) {
            off.makeTranslation(s * k.track, k.r, z).premultiply(mat).multiply(spin);
            for (const m of k.wheelMeshes) m.setMatrixAt(m.count++, off);
        }
        dummy.position.set(car.x, .015, car.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(k.half[0] * 3.1, 1, k.half[1] * 2.5); dummy.updateMatrix();
        blob.setMatrixAt(b++, dummy.matrix);
    }
    blob.count = b; blob.instanceMatrix.needsUpdate = true;
    for (const k of kinds) for (const m of [...k.meshes, ...k.wheelMeshes]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
}


/* =====================================================================
   8. YOUR CAR
   ===================================================================== */

const hero = new THREE.Group();         // moves left and right
const chassis = new THREE.Group();      // leans and bounces
hero.add(chassis); scene.add(hero);
const wheels = [];
const paint = new THREE.MeshPhysicalMaterial({ color: SETTINGS.colours[0], metalness: .72, roughness: .30, clearcoat: 1, clearcoatRoughness: .035, envMapIntensity: 1.25 });
const brakeLight = new THREE.MeshStandardMaterial({ color: 0x3a0202, emissive: 0xff0402, emissiveIntensity: 3 });

const heroMaterials = {
    Paint: paint,
    Trim: new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, metalness: .6, roughness: .32, clearcoat: 1, clearcoatRoughness: .08 }),
    Black: new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: .62 }),
    Seat: new THREE.MeshStandardMaterial({ color: 0x3a0f0a, roughness: .6 }),
    Glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1016, roughness: .02, metalness: 0, transparent: true, opacity: .62, envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false }),
    Brakelight: brakeLight,
    Signallight: new THREE.MeshStandardMaterial({ color: 0x301400, emissive: 0xff6a10, emissiveIntensity: 1.4 }),
    Headlight: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfeaff, emissiveIntensity: 9 }),
    Mirror: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: .03 }),
    Brake: new THREE.MeshStandardMaterial({ color: 0xb01008, metalness: .4, roughness: .35 }),
    Disc: new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 1, roughness: .45 }),
    Tireside: new THREE.MeshStandardMaterial({ color: 0x101011, roughness: .8 }),
    Tiretread: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: .95 }),
    Rim1: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, metalness: .9, roughness: .32 }),
    Rim2: new THREE.MeshStandardMaterial({ color: 0xd8dade, metalness: 1, roughness: .16 })
};

// Blue fire behind the car during nitro
const flames = [-.42, .42].map((x) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(.10, 1, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, .5), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: "varying float a; void main(){ a = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: "varying float a; void main(){ gl_FragColor = vec4(mix(vec3(1.4,2.4,6.), vec3(5.,1.5,.3), a) * pow(1. - a, 1.8), 1.); }"
    }));
    m.position.set(x, .36, 2.0); m.visible = false; chassis.add(m);
    return m;
});

// Sparks
const SPARKS = 90, sparkPos = new Float32Array(SPARKS * 3).fill(-99), sparkVel = Array.from({ length: SPARKS }, () => new THREE.Vector3()), sparkLife = new Float32Array(SPARKS);
const sparkGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: new THREE.Color(9, 4, 1), size: .055, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
sparks.frustumCulled = false; scene.add(sparks);
let sparkNext = 0;
function spray(x, y, z, n, dir) {
    for (let i = 0; i < n; i++) {
        const k = sparkNext++ % SPARKS;
        sparkPos.set([x, y, z + Math.random() * .8], k * 3); sparkLife[k] = .35 + Math.random() * .5;
        sparkVel[k].set(dir * Math.random() * 5 + (Math.random() - .5) * 3, 1 + Math.random() * 4, 6 + Math.random() * 16);
    }
}


/* =====================================================================
   9. LOADING
   ===================================================================== */

const startButton = $("start");
const parts = { car: 0, sky: 0 };
const progress = (name) => (e) => {
    parts[name] = Math.min(1, e.loaded / (name === "car" ? 651748 : 1397783));
    startButton.textContent = "Loading " + Math.round((parts.car * .3 + parts.sky * .7) * 100) + "%";
};

async function load() {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [gltf, hdr] = await Promise.all([
        loader.loadAsync("car.glb", progress("car")),
        new HDRLoader().loadAsync("sky.hdr", progress("sky"))
    ]);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.environmentIntensity = .62;
    scene.environmentRotation.y = 2.5;
    hdr.dispose(); pmrem.dispose();

    const model = gltf.scene;
    model.rotation.y = Math.PI;         // the model looks the other way
    model.traverse((o) => {
        if (!o.isMesh) return;
        const name = o.material.name;
        o.material = heroMaterials[name] || heroMaterials.Black;
        o.castShadow = name !== "Glass"; o.receiveShadow = name !== "Glass";
        if (name === "Glass") o.renderOrder = 2;
    });
    model.updateMatrixWorld(true);
    // wheels stay on the ground, the body leans
    for (const n of ["WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR"]) {
        const hub = model.getObjectByName(n);
        wheels.push({ hub, spin: model.getObjectByName(n + "_spin"), front: n.includes("Front") });
    }
    const body = model.getObjectByName("Body");
    const inner = new THREE.Group(); inner.rotation.y = Math.PI; inner.add(body); chassis.add(inner);
    hero.add(model);

    startButton.textContent = "Start";
    startButton.disabled = false;
}


/* =====================================================================
   10. SOUND - made by the browser, no sound files
   ===================================================================== */

let audio = null;
function startSound() {
    if (audio) { audio.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx(), out = ctx.createGain(), squash = ctx.createDynamicsCompressor();
    out.gain.value = .5; out.connect(squash).connect(ctx.destination);
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const engine = ctx.createGain(), low = ctx.createBiquadFilter(), shape = ctx.createWaveShaper();
    low.type = "lowpass"; low.Q.value = 1.2; engine.gain.value = 0;
    shape.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 256 - 1) * 2.4));
    const osc = [[.5, .5, "sawtooth"], [1, .42, "sawtooth"], [1.503, .22, "square"], [2.01, .16, "sawtooth"]].map(([ratio, level, type]) => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; g.gain.value = level * .5; o.connect(g).connect(shape); o.start();
        return [o, ratio];
    });
    shape.connect(low).connect(engine).connect(out);
    const loopNoise = (type, f, q) => {
        const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = noiseBuffer; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
        s.connect(b).connect(g).connect(out); s.start(); return { b, g };
    };
    audio = { ctx, out, osc, low, engine, noiseBuffer, wind: loopNoise("bandpass", 500, .4), nitro: loopNoise("bandpass", 1500, .7) };
}
function burst(freq, time, level, to) {
    if (!audio) return;
    const { ctx, out, noiseBuffer } = audio, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuffer; f.type = "bandpass"; f.Q.value = .8;
    f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + time);
    g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(.001, t + time);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + time);
}
function updateSound() {
    if (!audio) return;
    const t = audio.ctx.currentTime, on = state === "play" ? 1 : 0, set = (p, v) => p.setTargetAtTime(v, t, .05);
    const hz = 34 + game.rpm * 118;
    for (const [o, r] of audio.osc) set(o.frequency, hz * r);
    set(audio.low.frequency, 260 + game.rpm * 1500 + game.gas * 700);
    set(audio.engine.gain, on * (.13 + game.gas * .12));
    set(audio.wind.g.gain, on * Math.pow(game.speed / 80, 2) * .22);
    set(audio.nitro.g.gain, on * (game.boost ? .16 : 0));
}


/* =====================================================================
   11. CONTROLS
   ===================================================================== */

const keys = { left: false, right: false, gas: false, brake: false, nitro: false };
const keyNames = {
    ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "gas", KeyW: "gas",
    ArrowDown: "brake", KeyS: "brake", Space: "nitro", ShiftLeft: "nitro", ShiftRight: "nitro"
};
addEventListener("keydown", (e) => {
    const k = keyNames[e.code];
    if (k && state === "play") { keys[k] = true; e.preventDefault(); }
    if (e.repeat) return;
    if (e.code === "KeyC" && state === "play") game.view = (game.view + 1) % 3;
    if (e.code === "KeyM" && audio) audio.out.gain.value = audio.out.gain.value ? 0 : .5;
    if (e.code === "Escape" || e.code === "KeyP") state === "play" ? pause() : state === "pause" && resume();
});
addEventListener("keyup", (e) => { const k = keyNames[e.code]; if (k) keys[k] = false; });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
document.addEventListener("visibilitychange", () => { if (document.hidden && state === "play") pause(); });
document.addEventListener("contextmenu", (e) => isTouch && e.preventDefault());
for (const b of document.querySelectorAll("#touch button")) {
    const set = (on) => (e) => { e.preventDefault(); keys[b.dataset.key] = on; b.classList.toggle("down", on); };
    b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); set(true)(e); });
    for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(n, set(false));
}


/* =====================================================================
   12. GAME RULES
   ===================================================================== */

let state = "menu";                     // menu, play, crash, pause, over
const store = {
    get: (k, d) => { try { return localStorage.getItem("sunset-" + k) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem("sunset-" + k, v); } catch { /* private window */ } }
};
let best = +store.get("best", 0) || 0;
const game = { speed: 0, x: 0, vx: 0, distance: 0, score: 0, nitro: 1, combo: 0, comboTime: 0, top: 0, rpm: .2, gear: 1, gas: 0, boost: false, shake: 0, time: 0, view: 0, crash: 0, spin: 0 };

function toast(text) {
    const t = $("toast"); t.textContent = text; t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
}
function newGame() {
    Object.assign(game, { speed: 22, x: 0, vx: 0, score: 0, run: 0, nitro: 1, combo: 0, comboTime: 0, top: 0, shake: 0, crash: 0, spin: 0, time: 0 });
    hero.rotation.set(0, 0, 0); hero.position.y = 0;
    cars = [];
    for (let i = 0; i < SETTINGS.startTraffic; i++) cars.push(place({ roll: 0 }, -90 - i * 52));
    startSound();
    $("over").hidden = true;
    document.body.className = document.body.className.replace(/menu|play/g, "").trim() + " play";
    state = "play";
    document.activeElement?.blur();
}
function finish(title, button) {
    $("overTitle").textContent = title;
    $("again").textContent = button;
    $("finalScore").textContent = Math.floor(game.score).toLocaleString("en-IN");
    $("finalDistance").textContent = (game.run / 1000).toFixed(1) + " km";
    $("finalSpeed").textContent = Math.round(game.top * 3.6) + " km/h";
    document.body.classList.remove("play");
    $("over").hidden = false;
    $("again").focus({ preventScroll: true });
}
function pause() { state = "pause"; for (const k in keys) keys[k] = false; finish("Paused", "Continue"); }
function resume() { state = "play"; $("over").hidden = true; document.body.classList.add("play"); document.activeElement?.blur(); }
function crash(car) {
    state = "crash"; game.crash = 0; game.hit = Math.sign(game.x - car.x) || 1; game.shake = 1.4;
    game.keep = game.speed; car.speed += 9;
    spray(lerp(game.x, car.x, .5), .6, -1.8, 60, 0);
    burst(420, .9, 1.2, 70); burst(2600, .5, .5, 500);
    const old = best;
    if (game.score > best) { best = Math.floor(game.score); store.set("best", best); }
    game.record = game.score > old && old > 0;
}

startButton.addEventListener("click", newGame);
$("again").addEventListener("click", () => (state === "pause" ? resume() : newGame()));
$("toMenu").addEventListener("click", () => {
    $("over").hidden = true; state = "menu"; cars = []; hero.rotation.set(0, 0, 0); game.x = game.vx = game.spin = 0;
    document.body.classList.add("menu");
});
$("pauseButton").addEventListener("click", pause);

// Colour buttons on the start screen
const names = ["Red", "Orange", "White", "Blue", "Green", "Black"];
function choose(i) {
    paint.color.set(SETTINGS.colours[i]); store.set("colour", i);
    [...$("colours").children].forEach((b, k) => b.setAttribute("aria-pressed", k === i));
}
SETTINGS.colours.forEach((c, i) => {
    const b = document.createElement("button");
    b.style.setProperty("--c", c); b.setAttribute("aria-label", names[i] || c);
    b.addEventListener("click", () => choose(i));
    $("colours").append(b);
});
choose(clamp(+store.get("colour", 0) || 0, 0, SETTINGS.colours.length - 1));

function drive(dt) {
    const kmh = game.speed * 3.6;
    const gas = keys.gas || (isTouch && !keys.brake);
    game.boost = keys.nitro && game.nitro > 0.01 && !keys.brake;
    const limit = (game.boost ? SETTINGS.nitroSpeed : SETTINGS.topSpeed) / 3.6;
    game.gas = lerp(game.gas, gas || game.boost ? 1 : 0, 1 - Math.exp(-dt * 8));

    // speed
    if (keys.brake) game.speed -= 34 * dt;
    else if (gas || game.boost) game.speed += SETTINGS.acceleration * (game.boost ? 1.7 : 1) * Math.max(-.6, 1 - Math.pow(game.speed / limit, 1.6)) * dt;
    else game.speed -= (1.5 + game.speed * .06) * dt;
    game.speed = clamp(game.speed, 8, 100);
    game.nitro = clamp(game.nitro + (game.boost ? -dt / 3.4 : dt / 26), 0, 1);

    // steering, and the road pushes the car out in a curve
    const steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const reach = (4.2 + game.speed * .088) * SETTINGS.steering;
    game.vx = lerp(game.vx, steer * reach, 1 - Math.exp(-dt * (steer ? 6.5 : 9)));
    game.x += (game.vx - bendAmount.value.x * game.speed * 55) * dt;

    // rails
    const min = -7.35, max = 5.85;
    if (game.x < min || game.x > max) {
        const s = game.x < min ? -1 : 1;
        game.x = clamp(game.x, min, max); game.vx = -s * 2.4;
        if (game.speed > 18) { spray(game.x + s * 1.1, .55, .5, 14, -s); burst(1500, .28, .35, 600); game.shake = Math.max(game.shake, .45); game.speed *= .93; game.combo = 0; }
    }

    // score
    game.run += game.speed * dt;
    game.score += game.speed * dt * (.25 + Math.pow(kmh / 150, 2));
    game.top = Math.max(game.top, game.speed);
    game.time += dt;
    if ((game.comboTime -= dt) < 0) game.combo = 0;

    // more traffic as you go
    const want = Math.min(SETTINGS.maxTraffic, SETTINGS.startTraffic + Math.floor(game.run / 900));
    if (cars.length < want) cars.push(place({ roll: 0 }, -420 - Math.random() * 90));

    // hits and close passes
    for (const c of cars) {
        const [w, l] = kinds[c.kind].half, gapX = Math.abs(c.x - game.x) - w - 1.02, gapZ = Math.abs(c.z) - l - 2.12;
        if (gapX < 0 && gapZ < 0) return crash(c);
        if (gapZ < 0) c.near = Math.min(c.near, gapX);
        if (!c.passed && c.z > l + 2.3) {
            c.passed = true;
            if (c.near < 1.05 && kmh > 90) {
                game.combo++; game.comboTime = 5;
                const points = 100 * game.combo;
                game.score += points; game.nitro = Math.min(1, game.nitro + .14);
                toast((game.combo > 1 ? "Close pass x" + game.combo : "Close pass") + "  +" + points);
                burst(900, .35, .32, 300);
            }
        }
    }
}

function moveTraffic(dt) {
    for (const c of cars) {
        // slow down behind a slower car
        let v = c.speed;
        for (const o of cars) if (o !== c && Math.abs(o.x - c.x) < 2.2) { const gap = c.z - o.z - kinds[c.kind].half[1] - kinds[o.kind].half[1]; if (gap > 0 && gap < 16) v = Math.min(v, o.now ?? o.speed); }
        // never let three vehicles close the whole road
        const beside = cars.filter((o) => o !== c && o.lane !== c.lane && Math.abs(o.z - c.z) < 13);
        if (beside.length > 1 && c.lane === 1) v += 6;
        c.now = lerp(c.now ?? v, v, 1 - Math.exp(-dt * 2));
        c.z += (game.speed - c.now) * dt; c.roll += (c.now / kinds[c.kind].r) * dt;
        // sometimes change lane, only far ahead of you
        if ((c.wait -= dt) < 0 && c.kind < 3) {
            c.wait = 5 + Math.random() * 9;
            const to = clamp(c.lane + (Math.random() < .5 ? -1 : 1), 0, 2);
            if (c.z < -70 && !cars.some((o) => o !== c && o.lane === to && Math.abs(o.z - c.z) < 24)) c.lane = to;
        }
        const dx = LANES[c.lane] - c.x; c.shift = clamp(dx, -1, 1); c.x += clamp(dx, -1, 1) * 1.7 * dt;
        if (c.z > 34) place(c, -330 - Math.random() * 170);
        else if (c.z < -620) c.z = -620;
    }
    for (const c of others) {
        c.z += (game.speed + c.speed) * dt; c.roll += (c.speed / kinds[c.kind].r) * dt;
        if (c.z > 90) { const lane = c.x; dress(c); c.x = lane; c.oncoming = true; c.z = -560 - Math.random() * 260; }
    }
}
for (let i = 0; i < 9; i++) others.push(Object.assign(dress({ roll: 0 }), { oncoming: true, x: 15.2 + LANES[i % 3], z: 60 - i * 82 - (i % 3) * 14 }));


/* =====================================================================
   13. CAMERA AND EFFECTS
   ===================================================================== */

let composer = null, bloom, speedPass, quality = 1;
if (!isTouch) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .20, .5, 1.9);
    composer.addPass(bloom);
    speedPass = new ShaderPass({
        uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uMid: { value: new THREE.Vector2(.5, .52) } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uBlur; uniform vec2 uMid;
            void main(){
                vec2 d = vUv - uMid; float r = length(d * vec2(1.25, 1.));
                float k = uBlur * smoothstep(.20, .75, r);
                float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453);
                vec3 c = vec3(0.);
                for (int i = 0; i < 9; i++) c += texture2D(tDiffuse, vUv - d * k * ((float(i) + j) / 9.)).rgb;
                c /= 9.;
                c *= 1. - .34 * smoothstep(.42, .95, r);
                gl_FragColor = vec4(c, 1.);
            }`
    });
    composer.addPass(speedPass);
    composer.addPass(new OutputPass());
}

function resize() {
    const w = innerWidth, h = innerHeight, ratio = Math.min(devicePixelRatio, isTouch ? 1.6 : 1.75) * quality;
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    composer?.setPixelRatio(ratio); composer?.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

const eye = new THREE.Vector3(3, 1, -6), look = new THREE.Vector3(), eyeTo = new THREE.Vector3(), lookTo = new THREE.Vector3();
let fov = 40;
function moveCamera(dt, t) {
    const tall = clamp(1.25 / camera.aspect, 1, 2.1);  // phones held upright need more distance
    let want = 40, speedy = Math.pow(game.speed / 70, 1.5), ease = 5;
    if (state === "menu") {
        const a = calm ? 2.55 : 2.6 + Math.sin(t * .11) * .42, r = 6.7 * (camera.aspect < 1 ? 1.75 : 1);
        eyeTo.set(Math.sin(a) * r + game.x, 1.05 + Math.sin(t * .13) * .22, Math.cos(a) * r);
        // keep the car on the right, the words are on the left
        const push = camera.aspect < 1 ? 0 : -1.45;
        lookTo.set(game.x + Math.cos(a) * push, camera.aspect < 1 ? -.75 : .62, -Math.sin(a) * push);
        ease = 2.5;
    } else if (state === "crash" || state === "over") {
        eyeTo.set(game.x + 4.2, 2.1, 5.6 * tall); lookTo.set(game.x - (camera.aspect < 1 ? 0 : 1.5), camera.aspect < 1 ? -.5 : .5, camera.aspect < 1 ? 0 : -1.1); ease = 1.7; want = 44;
    } else if (game.view === 1) {
        eyeTo.set(game.x, 1.13, -.55); lookTo.set(game.x + game.vx * .12, .95, -20); want = 66 + speedy * 11; ease = 60;
    } else {
        const far = game.view === 2 ? 1.4 : 1;
        eyeTo.set(game.x * .86, (1.72 + (far - 1) * 2.2) * Math.sqrt(tall), (5.15 + speedy * .75 + (game.boost ? .7 : 0)) * far * tall);
        lookTo.set(game.x * .92 + game.vx * .05, .86, -7); want = 54 + speedy * 13 + (game.boost ? 6 : 0); ease = 9;
    }
    const k = 1 - Math.exp(-dt * ease);
    eye.lerp(eyeTo, k); look.lerp(lookTo, k);
    fov = lerp(fov, want, 1 - Math.exp(-dt * 4));
    camera.fov = fov; camera.updateProjectionMatrix();
    const shake = calm ? 0 : game.shake * .22 + (state === "play" ? speedy * .010 : 0);
    camera.position.set(eye.x + Math.sin(t * 47) * shake, eye.y + Math.sin(t * 61 + 1) * shake, eye.z);
    camera.lookAt(look);
    if (state === "play") camera.rotateZ(-game.vx * .0035);
    game.shake *= Math.exp(-dt * 5);
    chassis.visible = game.view !== 1 || state !== "play";
    if (speedPass) speedPass.uniforms.uBlur.value = state === "play" && !calm ? clamp(speedy * .10 + (game.boost ? .08 : 0), 0, .24) : 0;
}

function moveHero(dt, t) {
    hero.position.x = game.x;
    const yaw = state === "crash" || state === "over" ? game.spin : -Math.atan2(game.vx, Math.max(game.speed, 14)) * 1.15;
    hero.rotation.y = yaw;
    const push = (keys.gas || game.boost ? 1 : 0) - (keys.brake ? 1.6 : 0);
    chassis.rotation.z = lerp(chassis.rotation.z, state === "play" ? game.vx * .0052 : 0, 1 - Math.exp(-dt * 7));
    chassis.rotation.x = lerp(chassis.rotation.x, state === "play" ? push * .009 : 0, 1 - Math.exp(-dt * 6));
    chassis.position.y = Math.sin(t * 23) * .0022 * Math.min(1, game.speed / 30) + Math.sin(t * 9.1) * .003;
    for (const w of wheels) {
        w.spin.rotation.x += (game.speed / .38) * dt;
        if (w.front) w.hub.rotation.y = lerp(w.hub.rotation.y, state === "play" ? -game.vx * .035 : state === "menu" ? .22 : 0, 1 - Math.exp(-dt * 10));
    }
    brakeLight.emissiveIntensity = keys.brake || state === "crash" ? 12 : 2;
    for (const f of flames) { f.visible = game.boost && state === "play"; f.scale.set(1, 1, .75 + Math.random() * .7); }
    dummy.position.set(game.x, .016, 0); dummy.rotation.set(0, yaw, 0); dummy.scale.set(3.5, 1, 5.7); dummy.updateMatrix();
    blob.setMatrixAt(0, dummy.matrix);
    for (let i = 0; i < SPARKS; i++) {
        if (sparkLife[i] <= 0) continue;
        sparkLife[i] -= dt; sparkVel[i].y -= 13 * dt;
        sparkPos[i * 3] += sparkVel[i].x * dt; sparkPos[i * 3 + 1] = Math.max(.02, sparkPos[i * 3 + 1] + sparkVel[i].y * dt); sparkPos[i * 3 + 2] += sparkVel[i].z * dt;
        if (sparkLife[i] <= 0) sparkPos[i * 3 + 1] = -99;
    }
    sparkGeo.attributes.position.needsUpdate = true;
}

const hud = { score: $("score"), best: $("best"), speed: $("speed"), gear: $("gear"), nitro: $("nitro") };
function updateHud() {
    const kmh = game.speed * 3.6, steps = [0, 48, 88, 132, 180, 232, 400];
    let g = 1; while (kmh > steps[g]) g++;
    game.gear = g;
    game.rpm = lerp(game.rpm, clamp(.28 + .72 * (kmh - steps[g - 1]) / (Math.min(steps[g], 330) - steps[g - 1]), .2, 1), .14);
    hud.score.textContent = Math.floor(game.score).toLocaleString("en-IN");
    hud.best.textContent = Math.max(best, Math.floor(game.score)).toLocaleString("en-IN");
    hud.speed.textContent = Math.round(kmh);
    hud.gear.textContent = g;
    hud.nitro.style.transform = `scaleX(${game.nitro.toFixed(3)})`;
}


/* =====================================================================
   14. THE LOOP - runs about 60 times every second
   ===================================================================== */

let last = 0, slow = 0, checked = 0, total = 0;
function frame(now) {
    requestAnimationFrame(frame);
    const real = (now - last) / 1000 || 0; last = now;
    const dt = Math.min(real, 1 / 20);
    if (state === "pause") { updateSound(); return; }
    total += dt;

    if (state === "menu") { game.speed = lerp(game.speed, 24, dt); game.x = lerp(game.x, 0, dt * 3); game.boost = false; }
    if (state === "play") drive(dt);
    if (state === "crash") {
        game.crash += dt;
        game.speed = Math.max(0, game.speed - (game.speed * 1.5 + 9) * dt);
        game.spin += game.hit * -2.6 * Math.exp(-game.crash * 1.9) * dt * Math.min(1, game.keep / 40);
        game.x = clamp(game.x + game.hit * 5 * Math.exp(-game.crash * 3) * dt, -7.2, 5.7);
        if (game.crash < .7) spray(game.x, .3, 1, 2, game.hit);
        if (game.crash > 1.9) { state = "over"; finish(game.record ? "New best" : "Crashed", "Play again"); }
    }
    if (state === "over") game.speed = 0;

    game.distance += game.speed * dt;
    const d = game.distance, c = SETTINGS.curves;
    bendAmount.value.set((Math.sin(d / 330) + .7 * Math.sin(d / 187 + 1.3)) * .00034 * c, (Math.sin(d / 410 + 2) + .5 * Math.sin(d / 230)) * .000075 * c - .00003);
    world.position.z = d % LOOP;
    for (const [t, metres] of moving) t.offset.y = (d / metres) % 1;

    moveTraffic(dt);
    drawTraffic();
    moveHero(dt, total);
    moveCamera(dt, total);
    sun.target.position.set(game.x * .5, 0, -14); sun.position.copy(sun.target.position).addScaledVector(SUN, 100);
    if (state !== "menu") updateHud();
    updateSound();
    composer ? composer.render(dt) : renderer.render(scene, camera);

    // if the device is slow, draw fewer pixels
    if (real < .2) { slow += real; checked++; }
    if (checked === 90) {
        if (slow / 90 > 1 / 42 && quality > .5) { quality = Math.max(.5, quality * .82); if (quality < .7 && bloom) bloom.enabled = false; resize(); }
        slow = checked = 0;
    }
}

load().then(() => requestAnimationFrame(frame)).catch((error) => {
    console.error(error);
    startButton.textContent = "Could not load";
    document.querySelector("#menu .credit").textContent = "Open this page with Live Server or from GitHub Pages, and keep car.glb and sky.hdr in the same folder.";
});

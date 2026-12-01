// === GLOBALS ===
let canvas;
let gl;

// === SHADERS & PROGRAMS ===

const vertexShaders = {
xyz_rgba: `#version 300 es
 precision highp float;
 in vec3 xyz;
 in vec4 rgba;
 uniform mat4 camera;
 uniform float point_size;
 uniform float minWidth;
 out vec4 color;
 in float index;

 void main(void) {
 gl_Position = camera * vec4(xyz, 1.0);

 float size = point_size;
 color = rgba;
 if (size < minWidth) {
 color.a *= size / minWidth;
 size = minWidth;
 }
 gl_PointSize = size;
 }`,

xy: `#version 300 es
 precision highp float;
 in vec2 xy;
 uniform mat4 camera;
 uniform mat4 pose;
 uniform float frustum_size;
 out vec2 v_uv;

 void main(void) {
 gl_Position = camera * pose * (vec4(frustum_size, frustum_size, frustum_size, 1.0) * vec4(xy, 1.0, 1.0));
 v_uv = xy;
 }`,

depth: `#version 300 es
 precision highp float;
 uniform mat4 camera;
 uniform mat4 pose;
 uniform sampler2D depth;
 uniform float depthscale;
 uniform bool depth_reject_blue;
 uniform float point_size;
 uniform int width;
 uniform int height;
 uniform int stride;
 uniform float max_grad;
 out vec2 v_uv;

 float d(vec2 p) {
 vec4 rgba = texture(depth, p);
 return depthscale * (rgba.r + rgba.g/256.0);
 }

 void main(void) {
 int x = gl_VertexID % (width / stride) * stride;
 int y = gl_VertexID / (width / stride) * stride;
 vec2 uv;
 uv.x = (float(x) + 0.5) / float(width);
 uv.y = (float(y) + 0.5) / float(height);
 vec4 sample_depth = texture(depth, uv);
 highp float z = depthscale * (sample_depth.r + sample_depth.g/256.0);
 // Cull points with high gradient.
 vec2 dx = vec2(1.0 / float(width), 0.0);
 vec2 dy = vec2(0.0, 1.0 / float(height));
 highp float gx = abs(d(uv + dx) - d(uv - dx));
 highp float gy = abs(d(uv + dy) - d(uv - dy));
 if ((depth_reject_blue && sample_depth.b > 0.5) || gx > max_grad * z || gy > max_grad * z) {
 z = 0.0;
 }
 if (z <= 0.0) {
 gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
 gl_PointSize = 1.0;
 return;
 }
 gl_Position = camera * pose * vec4(uv.x * z, uv.y * z, z, 1.0);
 v_uv = uv;
 gl_PointSize = point_size * z / gl_Position[3];
 }`,

linesegment: `#version 300 es
 precision highp float;
 uniform mat4 camera;
 uniform float width;
 uniform float height;
 uniform float lineWidth;
 uniform float minWidth;
 in vec3 xyz0;
 in vec3 xyz1;
 in vec4 rgba;
 out vec4 color;

 void main(void) {
 vec4 zero4 = vec4(0.0, 0.0, 0.0, 0.0);
 vec4 p0 = camera * vec4(xyz0, 1.0);
 vec4 p1 = camera * vec4(xyz1, 1.0);
 color = rgba;
 if (p0.w < 0.0 || p1.w < 0.0) {
 gl_Position = zero4;
 color = zero4;
 return;
 }

 // Project into 2d to do line width calculations.
 float p0w = p0.w;
 float p1w = p1.w;
 p0 /= p0w;
 p1 /= p1w;

 // Constant screen-pixel radius, independent of depth.
 float r0 = lineWidth;
 float r1 = lineWidth;

 // Alpha modifier at each end.
 float r0a = 1.0;
 float r1a = 1.0;
 if (r0 < minWidth) {
 r0a = r0 / minWidth;
 r0 = minWidth;
 }
 if (r1 < minWidth) {
 r1a = r1 / minWidth;
 r1 = minWidth;
 }

 // Length of segment (from center to center) in pixels,
 // and unit vector from p0 to p1.
 vec2 viewsize = vec2(width, height);
 vec2 unit = (p1.xy - p0.xy) * viewsize;
 float linelength = length(unit);
 unit /= linelength;

 // Angle of tangents. Positive angle means they tilt inwards
 // from p0 to p1.
 float theta = asin((r0 - r1) / linelength);

 vec4 p;
 float r;
 float side = float(2*(gl_VertexID % 2) - 1);
 if (gl_VertexID < 2) {
 p = p0;
 r = r0;
 color.a *= r0a;
 } else {
 p = p1;
 r = r1;
 color.a *= r1a;
 }

 vec2 offset = vec2(-unit.y, unit.x);
 gl_Position = p + vec4(
 (unit * (sin(theta) * r) + offset * cos(theta) * side * r) / viewsize,
 0.0, 0.0);
 }`,
}

const fragmentShaders = {
vcolor: `#version 300 es
 precision highp float;
 in vec4 color;
 out vec4 outColor;

 void main(void) {
 outColor = color;
 }`,

tex: `#version 300 es
 precision highp float;
 in highp vec2 v_uv;
 uniform sampler2D image;
 uniform float alpha;
 out vec4 color;

 void main(void) {
 color = texture(image, v_uv);
 color.a *= alpha;
 }`,

overlay: `#version 300 es
 precision highp float;
 in highp vec2 v_uv;
 uniform sampler2D image;
 uniform sampler2D mask;
 uniform float alpha;
 uniform float mask_mix;
 out vec4 color;

 void main(void) {
 vec3 rgb = texture(image, v_uv).rgb;
 vec3 ent = texture(mask, v_uv).rgb;
 color = vec4(mix(rgb, ent, mask_mix), alpha);
 }`,

roundpoint: `#version 300 es
 precision highp float;
 in vec4 color;
 out vec4 outColor;

 void main(void) {
 vec2 d = 2.0*gl_PointCoord - vec2(1.0, 1.0);
 float d2 = dot(d, d);
 if (d2 > 1.0) {
 discard;
 }
 outColor = color;
 }`
}

const programs = {
 screen: ['xy', 'tex'], // For drawing texture on screen. Use corners buffer.
 cloud: ['depth', 'overlay'], // Point cloud with the entity mask over RGB.
 linequads: ['linesegment', 'vcolor'], // Two triangles per line segment.
 roundpoints: ['xyz_rgba', 'roundpoint'], // For drawing round points.
};

function gridBuffer() {
 const s = 100;
 const p = [];
 const y = 2;
 for (i = -s; i <= s; i++) {
 for (j = -s; j <= s; j++) {
 p.push(i, y, j, i+1, y, j);
 p.push(i, y, j, i, y, j+1);
 }
 }
 return p;
}

const buffers = {
 frustum: [0,0,0, 0,0,1, 0,0,0, 1,0,1, 0,0,0, 0,1,1, 0,0,0, 1,1,1,
 0,0,1, 1,0,1, 1,0,1, 1,1,1, 1,1,1, 0,1,1, 0,1,1, 0,0,1],
 frustum_points: [0,0,0, 0,0,1, 0,1,1, 1,0,1, 1,1,1],
 corners: [0,0, 1,0, 0,1, 1,1],
 grid: gridBuffer(),
};

const cameraInternal = {
 near: .01,
 far: 100,
 aspect_ratio: 1,
 xfrac: 1,
};

// Matrix mapping world to clip space.
function cameraMatrix(camera, pose) {
 var d = 1 / (cameraInternal.far - cameraInternal.near);
 var a = (cameraInternal.near + cameraInternal.far) * d;
 var b = - 2 * (cameraInternal.near * cameraInternal.far) * d;

 var w = camera.zoom;
 var h = camera.zoom * cameraInternal.aspect_ratio;
 var px = cameraInternal.xfrac - 1;
 var perspective = [
 w, 0, px, 0,
 0, -h, 0, 0,
 0, 0, a, b,
 0, 0, 1, 0
 ];
 var target = [0, 0, -camera.forward]; // Point to look at
 const dist = camera.distance;
 const lift = camera.elevation * Math.max(dist, 0.2);
 
 const follow_position = matT([-pose[0][3], -pose[1][3], -pose[2][3]]);
 let follow_rotation;
 if (camera.follow_rotation) {
 follow_rotation = [
 pose[0][0], pose[1][0], pose[2][0], 0,
 pose[0][1], pose[1][1], pose[2][1], 0,
 pose[0][2], pose[1][2], pose[2][2], 0,
 0, 0, 0, 1];
 } else {
 follow_rotation = matI();
 }
 return matCompose(
 perspective,
 matT([camera.panX || 0, lift + (camera.panY || 0), dist]), // View distance and pan
 matRx(camera.rx), matRy(camera.ry), // View angle (controlled with mouse)
 matT([-(camera.flyX || 0), -(camera.flyY || 0), -(camera.flyZ || 0)]),
 matT(target),
 follow_rotation,
 follow_position);
}

// Maps camera-coords to world coords.
function poseMatrix(data, i) {
 const intrinsics = data.intrinsics[i];
 const px = intrinsics[2];
 const py = intrinsics[3];
 const ifx = 1.0 / intrinsics[0];
 const ify = 1.0 / intrinsics[1];
 const tex_to_cam = [
 ifx, 0, -px*ifx, 0,
 0, ify, -py*ify, 0,
 0, 0, 1, 0,
 0, 0, 0, 1,
 ];
 const cp = data.poses[i];
 const pose = [
 cp[0][0], cp[0][1], cp[0][2], cp[0][3],
 cp[1][0], cp[1][1], cp[1][2], cp[1][3],
 cp[2][0], cp[2][1], cp[2][2], cp[2][3],
 0, 0, 0, 1];
 const result = matCompose(pose, tex_to_cam);
 return result;
}

// Matrix utilities

/**
 * Multiply together any number of matrices. If there are none, returns an
 * identity matrix.
 * @param {...*} var_args The matrices to be multiplied.
 * @return {Array}
 */
function matCompose(var_args) {
 var l = arguments.length;
 if (l == 0) {
 return matI();
 }
 var m = arguments[0];
 for (var i = 1; i < l; i++) {
 m = matMM(m, arguments[i]);
 }
 return m;
}

function matMM(a, b) {
 var c = [];
 for (var j = 0; j < 4; j++) {
 for (var i = 0; i < 4; i++) {
 var k = j*4;
 c.push(a[k]*b[i] + a[k+1]*b[i+4] + a[k+2]*b[i+8] + a[k+3]*b[i+12]);
 }
 }
 return c;
}

function matMV(m, v) {
 var c = [];
 for (var j = 0; j < 4; j++) {
 var k = j*4;
 c.push(m[k]*v[0] + m[k+1]*v[1] + m[k+2]*v[2] + m[k+3]*v[3]);
 }
 return c;
}

function matMV3(m, v) {
 var c = [];
 for (var j = 0; j < 3; j++) {
 var k = j*4;
 c.push(m[k]*v[0] + m[k+1]*v[1] + m[k+2]*v[2]);
 }
 return c;
}

function vec3VdotV(a, b) {
 return a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
}

function vec4Lerp(a, b, p) {
 const q = 1-p
 return [a[0]*q+b[0]*p, a[1]*q+b[1]*p, a[2]*q+b[2]*p, a[3]*q+b[3]*p]
}

function matRx(t) {
 const c = Math.cos(t);
 const s = Math.sin(t);
 return [
 1, 0, 0, 0,
 0, c,-s, 0,
 0, s, c, 0,
 0, 0, 0, 1
 ];
}

function matRy(t) {
 const c = Math.cos(t);
 const s = Math.sin(t);
 return [
 c, 0, s, 0,
 0, 1, 0, 0,
 -s, 0, c, 0,
 0, 0, 0, 1 
 ];
}

function matRz(t) {
 const c = Math.cos(t);
 const s = Math.sin(t);
 return [
 c,-s, 0, 0,
 s, c, 0, 0,
 0, 0, 1, 0,
 0, 0, 0, 1 
 ];
}

// Rotate by t about unit vector v (which can be a 3- or 4-vector).
function matRV(v, t) {
 const x = v[0];
 const y = v[1];
 const z = v[2];
 const c = Math.cos(t);
 const s = Math.sin(t);
 const m = 1 - c;
 return [
 x*x*m + c, x*y*m - z*s, x*z*m + y*s, 0,
 x*y*m + z*s, y*y*m + c, y*z*m - x*s, 0,
 x*z*m - y*s, y*z*m + x*s, z*z*m + c, 0,
 0, 0, 0, 1
 ];
}

function matScale(t) {
 return [
 t, 0, 0, 0,
 0, t, 0, 0,
 0, 0, t, 0,
 0, 0, 0, 1
 ];
}

function matScaleV(v) {
 return [
 v[0], 0, 0, 0,
 0, v[1], 0, 0,
 0, 0, v[2], 0,
 0, 0, 0, 1
 ];
}

function matI() {
 return [
 1, 0, 0, 0,
 0, 1, 0, 0,
 0, 0, 1, 0,
 0, 0, 0, 1
 ];
}

function matT([x, y, z]) {
 return [
 1, 0, 0, x,
 0, 1, 0, y,
 0, 0, 1, z,
 0, 0, 0, 1
 ];
}

function matTranspose(m) {
 return [
 m[0], m[4], m[ 8], m[12],
 m[1], m[5], m[ 9], m[13],
 m[2], m[6], m[10], m[14],
 m[3], m[7], m[11], m[15]
 ]
}

// === WEBGL SETUP ===

function initShaders(shaders, type) {
 const compiled = {};
 for (let i in shaders) {
 const s = gl.createShader(type);
 gl.shaderSource(s, shaders[i]);
 gl.compileShader(s);
 if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
 console.log('Compiling ' + i, gl.getShaderInfoLog(s));
 }
 compiled[i] = s;
 }
 return compiled;
}

function initPrograms(vertexShaders, fragmentShaders, programs) {
 for (let i in programs) {
 const p = gl.createProgram();
 gl.attachShader(p, vertexShaders[programs[i][0]]);
 gl.attachShader(p, fragmentShaders[programs[i][1]]);
 gl.linkProgram(p);
 if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
 console.log('Linking ' + i, gl.getProgramInfoLog(p));
 }
 const attribute = {};
 const uniform = {};
 let n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
 for (let i = 0; i < n; ++i) {
 const info = gl.getActiveAttrib(p, i);
 const loc = gl.getAttribLocation(p, info.name);
 if (loc >= 0) {
 attribute[info.name] = loc;
 }
 }
 n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
 for (let i = 0; i < n; ++i) {
 const info = gl.getActiveUniform(p, i);
 const loc = gl.getUniformLocation(p, info.name);
 if (loc) {
 uniform[info.name] = loc;
 }
 }
 programs[i].name = i;
 programs[i].program = p;
 programs[i].attribute = attribute;
 programs[i].uniform = uniform;
 }
}

function initBuffer(b) {
 const vb = gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER, vb);
 const data = new Float32Array(b);
 gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
 b.vb = vb;
 b.data = data;
}

function initBuffers(buffers) {
 for (const b in buffers) {
 initBuffer(buffers[b]);
 }
}
function glFailed() {
 document.getElementById('glfailed').style.display = "block";
}

let remaining_to_load = 0;
let texturesToLoad = 0;
let sceneLoadFailed = false;
let sceneRequest;
let dirty = true;
let loadGen = 0;

function setSceneProgress(value) {
 const bar = document.getElementById('scene-load-progress');
 if (value === null) bar.removeAttribute('value');
 else bar.value = value;
}

function failSceneLoad() {
 sceneLoadFailed = true;
 document.getElementById('scene-load-progress').hidden = true;
 const loadingEl = document.getElementById('loading');
 loadingEl.textContent = 'Point cloud failed to load. Try Refresh.';
 loadingEl.style.display = 'block';
}

function updateLoading() {
 if (sceneLoadFailed) return;
 if (remaining_to_load === 0) {
 document.getElementById('scene-load-progress').hidden = true;
 document.getElementById('loading').style.display = 'none';
 frame_time = Date.now();
 syncInputVideo();
 } else if (texturesToLoad > 0) {
 // The last 20% covers texture upload and the initial camera fit.
 const total = texturesToLoad + 1;
 const done = Math.max(0, total - remaining_to_load);
 setSceneProgress(80 + 20 * done / total);
 }
}

function leafName(path) {
 const i = path.lastIndexOf('/');
 if (i > 0) {
 return path.slice(i + 1);
 } else {
 return path;
 }
}

// Returns a buffer with the camera path. xyz 12 bytes each.
function buildPathBuffer(poses) {
 const vb = gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER, vb);
 const floats = new Float32Array(poses.length * 3);
 let index = 0;
 for (const p of poses) {
 floats[index] = p[0][3];
 floats[index+1] = p[1][3];
 floats[index+2] = p[2][3];
 index += 3;
 }
 gl.bufferData(gl.ARRAY_BUFFER, floats, gl.STATIC_DRAW);
 return {vb: vb, n: poses.length};
}

function pad5(i) {
 return i.toString().padStart(5, '0');
}

async function loadScene(packedurl, override) {
 const gen = ++loadGen;
 if (sceneRequest) sceneRequest.abort();
 sceneRequest = new AbortController();
 sceneLoadFailed = false;
 remaining_to_load = 1;
 texturesToLoad = 0;
 setSceneProgress(null);
 document.getElementById('scene-load-progress').hidden = false;
 const loadingEl = document.getElementById('loading');
 loadingEl.textContent = 'Loading...';
 loadingEl.style.display = 'block';
 data = {};
 resetState(state, parameterSpec.state, override);
 resetState(camera, parameterSpec.camera, override);
 const clipFromScene = override && override.clip_fps;
 state.clip_fps = (clipFromScene !== undefined && clipFromScene !== '')
  ? +clipFromScene
  : (+state.fps || 6);
 console.log(`Loading scene: ${packedurl}`);
 try {
 const packQuery = override && override.packv ? ('?v=' + override.packv) : '';
 const packed_data = await fetchPacked(
 `static/megaview/${packedurl}/scene.packed${packQuery}`, sceneRequest.signal,
 (received, total) => {
 if (gen === loadGen) setSceneProgress(total ? Math.min(80, 80 * received / total) : null);
 }
 );
 if (gen !== loadGen) return;
 const parsed = JSON.parse(await packed_data['data.json'].text());
 if (gen !== loadGen) return;
 loadingEl.textContent = 'Preparing point cloud…';
 setSceneProgress(80);
 const depthScale = parsed.depth_scale || 20;
 data = parsed;
 data.rgb = [];
 data.depth = [];
 data.mask = [];
 data.depth_scale = depthScale;
 data.path = buildPathBuffer(data.poses);

 for (let i = 0; i < data.poses.length; i++) {
 const rgb = packed_data[`rgb_${pad5(i)}.webp`] || packed_data[`rgb_${pad5(i)}.png`];
 data.rgb[i] = loadTexture(rgb, gl.LINEAR, gen);
 data.depth[i] = loadTexture(packed_data[`depthrgb_${pad5(i)}.png`], gl.NEAREST, gen);
 const maskBlob = packed_data[`mask_${pad5(i)}.png`];
 if (maskBlob) data.mask[i] = loadTexture(maskBlob, gl.LINEAR, gen);
 }
 await fitDefaultView(packed_data, override, gen);
 if (gen !== loadGen) return;
 dirty = true;
 syncScrub(true);
 } catch (err) {
 if (gen === loadGen) {
 console.error(err);
 failSceneLoad();
 }
 } finally {
 if (gen === loadGen) {
 remaining_to_load--;
 updateLoading();
 }
 }
}

function loadTexture(blob, filter, gen) {
 const t = gl.createTexture();
 const url = URL.createObjectURL(blob);
 const image = new Image();
 function finish() {
 URL.revokeObjectURL(url);
 if (gen !== loadGen) return;
 remaining_to_load--;
 updateLoading();
 }
 image.onload = function() {
 try {
 if (gen !== loadGen || sceneLoadFailed) return;
 gl.bindTexture(gl.TEXTURE_2D, t);
 gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
 gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
 gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
 t.ready = true;
 dirty = true;
 } catch (err) {
 console.error(err);
 failSceneLoad();
 } finally {
 finish();
 }
 };
 image.onerror = function() {
 if (gen === loadGen) failSceneLoad();
 finish();
 };
 texturesToLoad++;
 remaining_to_load++;
 image.src = url;
 return t;
}

function clamp(i, base, limit) {
 return (i < base ? base : i >= limit ? limit-1 : i);
}

function prepareDrawFrustum(size_factor, viewW, viewH) {
 const p = programs['linequads'];
 program(p);
 gl.uniform1f(p.uniform.width, viewW);
 gl.uniform1f(p.uniform.height, viewH);
 gl.uniform1f(p.uniform.minWidth, size_factor);
 gl.uniform1f(p.uniform.zOffset, 0.0);
 gl.uniform1i(p.uniform.maxLength, 1);
 gl.uniform1i(p.uniform.maxSolidLength, 1);
 gl.uniform1i(p.uniform.recolor, 0);
 gl.uniform1i(p.uniform.index_stride, 0);

 gl.bindBuffer(gl.ARRAY_BUFFER, buffers.frustum.vb);
 gl.enableVertexAttribArray(p.attribute.xyz0);
 gl.enableVertexAttribArray(p.attribute.xyz1);
 gl.vertexAttribDivisor(p.attribute.xyz0, 1);
 gl.vertexAttribDivisor(p.attribute.xyz1, 1);
 gl.vertexAttrib1f(p.attribute.segmentLength, 0.0);
 gl.vertexAttrib1f(p.attribute.index, 0.0);
 gl.vertexAttribPointer(p.attribute.xyz0, 3, gl.FLOAT, false, 24, 0);
 gl.vertexAttribPointer(p.attribute.xyz1, 3, gl.FLOAT, false, 24, 12);
}

function drawFrustum(camera_matrix, i, color, width) {
 const p = programs['linequads'];
 gl.uniformMatrix4fv(p.uniform.camera, true, matCompose(
 camera_matrix,
 poseMatrix(data, i),
 matScale(state.frustum_size)));
 gl.vertexAttrib4fv(p.attribute.rgba, color);
 gl.uniform1f(p.uniform.lineWidth, width);
 gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 8);
}

function prepareDrawFrustumPoints(size_factor, viewW, viewH) {
 const p = programs['roundpoints'];
 program(p);
 gl.uniform1f(p.uniform.width, viewW);
 gl.uniform1f(p.uniform.height, viewH);
 gl.uniform1f(p.uniform.minWidth, size_factor);
 gl.uniform1f(p.uniform.zOffset, 0.0);
 gl.uniform1i(p.uniform.recolor, 0);
 gl.uniform1i(p.uniform.index_stride, 0);

 gl.bindBuffer(gl.ARRAY_BUFFER, buffers.frustum_points.vb);
 gl.enableVertexAttribArray(p.attribute.xyz);
 gl.vertexAttrib1f(p.attribute.index, 0.0);
 gl.vertexAttribPointer(p.attribute.xyz, 3, gl.FLOAT, false, 12, 0);
}

function drawFrustumPoints(camera_matrix, i, color, size) {
 const p = programs['roundpoints'];
 gl.uniformMatrix4fv(p.uniform.camera, true, matCompose(
 camera_matrix,
 poseMatrix(data, i),
 matScale(state.frustum_size)));
 gl.vertexAttrib4fv(p.attribute.rgba, color);
 gl.uniform1f(p.uniform.point_size, size);
 gl.drawArrays(gl.POINTS, 0, 5);
}

function drawPath(camera_matrix, color, size_factor, width, dash) {
 const p = programs['linequads'];
 gl.uniformMatrix4fv(p.uniform.camera, true, camera_matrix);
 gl.vertexAttrib4fv(p.attribute.rgba, color);
 gl.uniform1f(p.uniform.minWidth, size_factor);
 gl.uniform1f(p.uniform.zOffset, 0.0);
 gl.uniform1f(p.uniform.lineWidth, width);
 gl.bindBuffer(gl.ARRAY_BUFFER, data.path.vb);

 const step = (2*dash) || 1;
 gl.vertexAttribPointer(p.attribute.xyz0, 3, gl.FLOAT, false, step * 12, 0);
 gl.vertexAttribPointer(p.attribute.xyz1, 3, gl.FLOAT, false, step * 12, (dash || 1) * 12);
 gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.floor((data.path.n-1) / step));
}

function prepareDrawImage(camera_matrix) {
 const p = programs['screen'];
 program(p);
 gl.uniformMatrix4fv(p.uniform.camera, true, camera_matrix);
 gl.bindBuffer(gl.ARRAY_BUFFER, buffers.corners.vb);
 gl.enableVertexAttribArray(p.attribute.xy);
 gl.vertexAttribPointer(p.attribute.xy, 2, gl.FLOAT, false, 8, 0);
 gl.uniform1f(p.uniform.frustum_size, state.frustum_size*1.001);
}
function drawImage(frame, tex, alpha) {
 if (!tex.ready) {
 return;
 }
 const p = programs['screen'];
 gl.uniformMatrix4fv(p.uniform.pose, true, poseMatrix(data, frame));
 gl.activeTexture(gl.TEXTURE0);
 gl.bindTexture(gl.TEXTURE_2D, tex);
 gl.uniform1i(p.uniform.image, 0)
 gl.uniform1f(p.uniform.alpha, alpha)
 gl.drawArrays(gl.TRIANGLE_STRIP, 0, buffers.corners.length/2);
}

function prepareDrawPoints(camera_matrix, stride, size, size_factor) {
 const p = programs['cloud'];
 program(p);
 gl.uniformMatrix4fv(p.uniform.camera, true, camera_matrix);
 gl.uniform1i(p.uniform.image, 0)
 gl.uniform1i(p.uniform.mask, 2)
 gl.uniform1i(p.uniform.depth, 1)
 gl.uniform1f(p.uniform.depthscale, data.depth_scale);
 gl.uniform1i(p.uniform.depth_reject_blue, data.depth_reject_channel === 'blue' ? 1 : 0);
 gl.uniform1f(p.uniform.max_grad, state.z_clamp * 2);
 gl.uniform1f(p.uniform.point_size, size * size_factor);
 gl.uniform1i(p.uniform.width, data.width);
 gl.uniform1i(p.uniform.height, data.height);
 gl.uniform1i(p.uniform.stride, stride);
}
function drawPoints(i, stride, alpha) {
 const depth_tex = data.depth[i];
 const color_tex = data.rgb[i];
 const mask_tex = data.mask && data.mask[i];
 if (!color_tex || !color_tex.ready || !depth_tex.ready) {
 return;
 }
 const p = programs['cloud'];
 const maskReady = mask_tex && mask_tex.ready;
 gl.uniform1f(p.uniform.alpha, alpha);
 gl.uniform1f(p.uniform.mask_mix, maskReady ? state.mask_mix : 0.0);
 gl.activeTexture(gl.TEXTURE0);
 gl.bindTexture(gl.TEXTURE_2D, color_tex);
 gl.activeTexture(gl.TEXTURE1);
 gl.bindTexture(gl.TEXTURE_2D, depth_tex);
 gl.activeTexture(gl.TEXTURE2);
 gl.bindTexture(gl.TEXTURE_2D, maskReady ? mask_tex : color_tex);
 gl.uniformMatrix4fv(p.uniform.pose, true, poseMatrix(data, i));
 gl.drawArrays(gl.POINTS, 0, totalPoints(stride));
}

function totalPoints(stride) {
 const w = data.width;
 const h = data.height;
 return (w/stride | 0) * (h/stride | 0);
}

function program(p) {
 gl.useProgram(p.program);
 for (const a of Object.values(p.attribute)) {
 gl.disableVertexAttribArray(a);
 gl.vertexAttribDivisor(a, 0);
 }
}

function* other_frames() {
 const step = state.every_nth || 1;
 const end = state.reveal ? state.frame : data.poses.length;
 for (let i = state.other_offset; i < end; i += step) {
 if (i === state.frame) continue;
 yield [i, 1.0];
 }
}

function colorTex(i, colorMode) {
 if (colorMode === 'mask' && data.mask && data.mask[i]) return data.mask[i];
 return data.rgb[i];
}

function drawScene(camera_matrix, size_factor, opaque, colorMode) {
 if (!state.show_back_facing) {
 gl.enable(gl.CULL_FACE);
 gl.cullFace(gl.FRONT);
 }

 // Other points
 switch (state.other_points) {
 case 'points':
 prepareDrawPoints(camera_matrix, state.other_stride, state.other_point_size, size_factor);
 for (const [i, fade] of other_frames()) {
 if ((fade == 1.0) == opaque) {
 drawPoints(i, state.other_stride, fade * state.other_points_alpha);
 }
 }
 break;
 }

 if (opaque) {
 // Current frame
 switch (state.show_points) {
 case 'points':
 prepareDrawPoints(camera_matrix, state.stride, state.point_size, size_factor);
 drawPoints(state.frame, state.stride, state.points_alpha);
 break;
 }
 }
 gl.disable(gl.CULL_FACE);
}
 
//

function drawPane(camera_matrix, size_factor, viewW, viewH, colorMode) {
 gl.disable(gl.CULL_FACE);
 drawScene(camera_matrix, size_factor, true, colorMode);

 prepareDrawFrustum(size_factor, viewW, viewH);
 if (state.other_frusta) {
 const other_color_start = rgba(colors.other_frusta);
 const other_color_end = rgba(colors.other_frusta_end);
 for (const [i] of other_frames()) {
 if (i != state.frame || !state.draw_frustum) {
 drawFrustum(
 camera_matrix, i,
 vec4Lerp(other_color_start, other_color_end, i / (data.poses.length-1)),
 state.other_frusta_width * size_factor);
 }
 }
 }
 if (state.draw_frustum) {
 drawFrustum(camera_matrix, state.frame, rgba(colors.frustum), state.frustum_width * size_factor);
 }
 if (state.draw_path) {
 drawPath(camera_matrix, rgba(colors.path), size_factor, state.path_width * size_factor, state.path_dash);
 }

 prepareDrawFrustumPoints(size_factor, viewW, viewH);
 if (state.other_frusta) {
 const other_color_start = rgba(colors.other_frusta);
 const other_color_end = rgba(colors.other_frusta_end);
 for (const [i] of other_frames()) {
 if (i != state.frame || !state.draw_frustum) {
 drawFrustumPoints(
 camera_matrix, i,
 vec4Lerp(other_color_start, other_color_end, i / (data.poses.length-1)),
 state.other_frusta_width * size_factor);
 }
 }
 }
 if (state.draw_frustum) {
 drawFrustumPoints(camera_matrix, state.frame, rgba(colors.frustum), state.frustum_width * size_factor);
 }

 prepareDrawImage(camera_matrix);
 if (state.other_image != 'empty') {
 for (const [i] of other_frames()) {
 if (i != state.frame || state.image == 'empty') {
 drawImage(i, colorTex(i, colorMode), 1.0);
 }
 }
 }
 if (state.image != 'empty') {
 drawImage(state.frame, colorTex(state.frame, colorMode), 1.0);
 }
 drawScene(camera_matrix, size_factor, false, colorMode);
}

function draw(state) {
 const back = state.background;
 gl.clearColor(back, back, back, 1.0);
 gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
 const bg = back < 0.5 ? 0 : 255;
 const fg = 255 - bg;
 document.body.style.setProperty('--bg', `${bg}`);
 document.body.style.setProperty('--fg', `${fg}`);

 if (!data || !data.poses) { return; }
 const size_factor = state.size_factor;
 cameraInternal.aspect_ratio = canvas.width / canvas.height;
 const camera_matrix = cameraMatrix(camera, data.poses[state.camera_frame]);
 gl.viewport(0, 0, canvas.width, canvas.height);
 gl.disable(gl.SCISSOR_TEST);
 drawPane(camera_matrix, size_factor, canvas.width, canvas.height, 'rgb');
}

function rgba(text, int=false) {
 function f(a, b) {
 const x = parseInt(a, 16);
 const y = b ? parseInt(b, 16) : x;
 if (isNaN(x) || isNaN(y)) {
 return 128;
 }
 return 16*x + y;
 }
 if (text[0] != '#') {
 text = '#' + text;
 }
 let col = [255,0,255,255];
 switch (text.length) {
 case 4: col = [f(text[1]), f(text[2]), f(text[3]), 255]; break;
 case 7: col = [f(text[1], text[2]), f(text[3], text[4]), f(text[5], text[6]), 255]; break;
 }
 if (int) {
 return col;
 }
 return [col[0]/255, col[1]/255, col[2]/255, col[3]/255];
}

const parameterSpec = {
 camera: {
 distance: 1.5,
 forward: 0, 
 elevation: 0.2,
 zoom: 1,
 panX: 0,
 panY: 0,
 flyX: 0,
 flyY: 0,
 flyZ: 0,
 follow: false,
 follow_rotation: true,
 rx: 0.5,
 ry: 0,
 },
 state: {
 draw_frustum: true,
 image: 'image',
 show_points: 'points',
 points_alpha: 1.0,
 stride: 1,
 point_size: 1.5,
 frustum_size: 0.25,
 z_clamp: 0.02,
 show_back_facing: false,
 // Others
 every_nth: 10,
 reveal: true,
 other_offset: 0,
 other_frusta: true,
 other_image: 'image',
 other_points: 'no',
 other_points_alpha: 1.0,
 other_stride: 1,
 other_point_size: 1.5,
 // Animation
 playing: true, 
 color_mode: 'rgb',
 mask_mix: 0.5,
 fps: 30,
 frame: 0,
 camera_frame: 0,
 // Misc
 background: 0.95,
 // Style
 frustum_width: 2,
 other_frusta_width: 1,
 draw_path: false,
 path_width: 2,
 path_dash: 0,
 },
 colors: {
 frustum: '#ff0000',
 other_frusta: '#6666ff',
 other_frusta_end: '#6666ff',
 path: '#888888',
 }
}

async function fetchPacked(url, signal, onProgress) {
 const results = {};
 const response = await fetch(url, {signal});
 if (!response.ok) throw new Error(`Could not load ${url}: HTTP ${response.status}`);
 const total = response.headers.get('content-encoding') ? 0 : Number(response.headers.get('content-length'));
 let blob;
 if (response.body && total > 0 && onProgress) {
 const reader = response.body.getReader();
 const chunks = [];
 let received = 0;
 onProgress(received, total);
 try {
 while (true) {
 const {done, value} = await reader.read();
 if (done) break;
 chunks.push(value);
 received += value.byteLength;
 onProgress(received, total);
 }
 } finally {
 reader.releaseLock();
 }
 blob = new Blob(chunks);
 } else {
 blob = await response.blob();
 }
 const prefix_size = new DataView(await blob.slice(0, 8).arrayBuffer()).getUint32(0);
 // Map name to start,end offsets (not including json_size).
 const json = JSON.parse(await blob.slice(8, prefix_size).text());
 for (const [key, [start, end, content_type]] of Object.entries(json)) {
 results[key] = blob.slice(start + prefix_size, end + prefix_size, content_type);
 }
 return results;
}

function percentileSorted(arr, p) {
 if (!arr.length) return 0;
 const i = Math.min(arr.length - 1, Math.max(0, Math.round((arr.length - 1) * p)));
 return arr[i];
}

function hasSceneCam(override, key) {
 return !!(override && override[key] !== undefined && override[key] !== '');
}

async function decodeDepthPixels(blob) {
 if (typeof createImageBitmap === 'function') {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  return img;
 }
 return new Promise((resolve, reject) => {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.onload = function () {
   const c = document.createElement('canvas');
   c.width = image.width;
   c.height = image.height;
   const ctx = c.getContext('2d');
   ctx.drawImage(image, 0, 0);
   URL.revokeObjectURL(url);
   resolve(ctx.getImageData(0, 0, image.width, image.height));
  };
  image.onerror = function () {
   URL.revokeObjectURL(url);
   reject(new Error('depth decode failed'));
  };
  image.src = url;
 });
}

async function fitDefaultView(packed_data, override, gen) {
 if (!data || !data.poses || !data.poses.length) return;
 if (hasSceneCam(override, 'distance') || hasSceneCam(override, 'flyX') || hasSceneCam(override, 'rx')) return;
 const n = data.poses.length;
 const frames = n === 1 ? [0] : (n === 2 ? [0, 1] : [0, n >> 1, n - 1]);
 const xs = [];
 const ys = [];
 const zs = [];
 const scale = data.depth_scale || 20;
 const pose0 = data.poses[0];
 const t0 = [pose0[0][3], pose0[1][3], pose0[2][3]];
 try {
  for (let f = 0; f < frames.length; f++) {
   const i = frames[f];
   const blob = packed_data[`depthrgb_${pad5(i)}.png`];
   if (!blob) continue;
   const img = await decodeDepthPixels(blob);
   if (gen !== loadGen) return;
   const w = img.width;
   const h = img.height;
   const px = img.data;
   const step = Math.max(1, Math.floor(Math.min(w, h) / 40));
   const PM = poseMatrix(data, i);
   for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
     const o = (y * w + x) * 4;
     if (data.depth_reject_channel === 'blue' && px[o + 2] > 127) continue;
     const z = scale * (px[o] / 255 + px[o + 1] / 255 / 256);
     if (z <= 1e-4) continue;
     const u = (x + 0.5) / w;
     const v = (y + 0.5) / h;
     const world = matMV(PM, [u * z, v * z, z, 1]);
     const rx = world[0] - t0[0];
     const ry = world[1] - t0[1];
     const rz = world[2] - t0[2];
     xs.push(pose0[0][0] * rx + pose0[1][0] * ry + pose0[2][0] * rz);
     ys.push(pose0[0][1] * rx + pose0[1][1] * ry + pose0[2][1] * rz);
     zs.push(pose0[0][2] * rx + pose0[1][2] * ry + pose0[2][2] * rz);
    }
   }
  }
 } catch (e) {
  return;
 }
 if (xs.length < 30) return;
 xs.sort(function (a, b) { return a - b; });
 ys.sort(function (a, b) { return a - b; });
 zs.sort(function (a, b) { return a - b; });
 const x0 = percentileSorted(xs, 0.05), x1 = percentileSorted(xs, 0.95);
 const y0 = percentileSorted(ys, 0.05), y1 = percentileSorted(ys, 0.95);
 const z0 = percentileSorted(zs, 0.05), z1 = percentileSorted(zs, 0.95);
 camera.flyX = 0.5 * (x0 + x1);
 camera.flyY = 0.5 * (y0 + y1);
 camera.flyZ = 0.5 * (z0 + z1);
 camera.panX = 0;
 camera.panY = 0;
 camera.zoom = 1;
 const radius = 0.5 * Math.hypot(x1 - x0, y1 - y0, z1 - z0);
 if (!hasSceneCam(override, 'distance')) {
  camera.distance = Math.max(0.7, Math.min(14, radius * 1.85 + 0.2));
 }
 if (!hasSceneCam(override, 'rx')) camera.rx = 0.42;
 if (!hasSceneCam(override, 'ry')) camera.ry = 0.62;
 if (!hasSceneCam(override, 'elevation')) camera.elevation = 0.12;
 dirty = true;
}

function resetState(target, spec, override={}) {
 for (const key in spec) {
 if (key in override) {
 const val = override[key];
 switch (typeof(spec[key])) {
 case "number": target[key] = +val; break;
 case "boolean": target[key] = !(val === false || val === "false" || val === "0" || val === ""); break;
 default: target[key] = val; break;
 }
 } else {
 target[key] = spec[key];
 }
 }
}

const state = {}; resetState(state, parameterSpec.state);
const camera = {}; resetState(camera, parameterSpec.camera);
const colors = {}; resetState(colors, parameterSpec.colors);

let data = false;
let frame_time = Date.now();
let scrubbing = false;
let stageVisible = false;
const viewerVisible = () => stageVisible && !document.hidden &&
 document.documentElement.dataset.projectView === 'interactive-viewer';

function observeViewer(stage) {
 function syncVisibility() {
  frame_time = Date.now();
  if (viewerVisible()) syncInputVideo();
  else document.querySelectorAll(viewerVideos).forEach(video => {
   video.pause();
   const clock = videoClocks.get(video);
   if (clock) clock.progressAt = 0;
  });
 }
 function setVisible(value) {
  if (stageVisible === value) return;
  stageVisible = value;
  syncVisibility();
 }
 if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting)).observe(stage);
 } else {
  const check = () => {
   const r = stage.getBoundingClientRect();
   setVisible(r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth);
  };
  window.addEventListener('scroll', check, {passive:true});
  window.addEventListener('resize', check);
  check();
 }
 document.addEventListener('visibilitychange', syncVisibility);
 document.addEventListener('project:view', syncVisibility);
}

function syncScrub(force) {
 const el = document.getElementById('play-scrub');
 const n = (data && data.poses && data.poses.length) || 1;
 const frame = Math.max(0, Math.min(n - 1, state.frame || 0));
 if (!el || (scrubbing && !force)) return;
 el.max = String(Math.max(0, n - 1));
 el.value = String(frame);
}

function seekFrame(index) {
 if (!data || !data.poses || !data.poses.length) return;
 const n = data.poses.length;
 state.frame = Math.max(0, Math.min(n - 1, index | 0));
 frame_time = Date.now();
 dirty = true;
 syncInputVideo();
 syncScrub(true);
}

function update(state) {
 const time = Date.now();
 const period = 1000.0 / state.fps;
 if (scrubbing || time - frame_time < period) {
 return;
 }
 frame_time += period;
 if (time - frame_time >= period) frame_time = time;
 if (state.playing && data.poses && data.poses.length) {
 state.frame = (state.frame + 1) % data.poses.length;
 dirty = true;
 syncInputVideo();
 syncScrub();
 }
}

function clipFps() {
 return state.clip_fps || state.fps || 6;
}

function playFps() {
 return state.fps || clipFps();
}

function clampVideoTime(video, t) {
 const dur = video.duration;
 if (!(isFinite(dur) && dur > 0)) return t;
 return Math.min(Math.max(0, t), Math.max(0, dur - 0.001));
}

function videoFrameTime(video, frame) {
 const n = (data && data.poses && data.poses.length) || 1;
 if (isFinite(video.duration) && video.duration > 0 && n > 0) {
  return clampVideoTime(video, (frame + 0.001) * (video.duration / n));
 }
 return clampVideoTime(video, (frame + 0.001) / clipFps());
}

function videoNativeFps(video, n) {
 if (isFinite(video.duration) && video.duration > 0 && n > 0) return n / video.duration;
 return clipFps();
}

function holdsFrame(video) {
 const n = (data && data.poses && data.poses.length) || 1;
 const dur = video.duration;
 const span = (isFinite(dur) && dur > 0 && n > 0) ? (dur / n) : (1 / clipFps());
 const start = state.frame * span;
 const t = video.currentTime || 0;
 return t >= start - 0.001 && t < start + span - 0.0001;
}

const viewerVideos = '#input-video, .cmp-grid video';
const videoClocks = new WeakMap();

function resetVideoClock(video, recovered = false) {
 const clock = {time: NaN, progressAt: 0, playAt: 0, playPending: false, seekAt: 0, recovered};
 if (!videoClocks.has(video)) {
  const sync = () => pullVideo(video);
  for (const event of ['loadedmetadata', 'canplay', 'seeked', 'error']) {
   video.addEventListener(event, sync);
  }
 }
 videoClocks.set(video, clock);
 return clock;
}

function setVideoSource(video, src, reload = false, recovered = false) {
 if (!reload && video.getAttribute('src') === src) return;
 video.pause();
 resetVideoClock(video, recovered);
 if (src) {
  if (video.getAttribute('src') !== src) video.src = src;
  else video.load();
 } else {
  video.removeAttribute('src');
  video.load();
 }
}

function seekableAt(video, time) {
 for (let i = 0; i < video.seekable.length; i++) {
  if (time >= video.seekable.start(i) && time < video.seekable.end(i)) return true;
 }
 return false;
}

function pullVideo(video) {
 if (!viewerVisible()) { video.pause(); return; }
 if (!video.getAttribute('src') || remaining_to_load > 0 || sceneLoadFailed ||
     !data || !data.poses || !data.poses.length) return;
 const clock = videoClocks.get(video) || resetVideoClock(video);
 const hidden = video.style.display === 'none';
 const ready = video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0;
 if (!state.playing || hidden) {
  if (!video.paused) video.pause();
  clock.progressAt = 0;
  clock.seekAt = 0;
  clock.playAt = 0;
  if (!hidden && ready && !video.seeking && !holdsFrame(video)) {
   const want = videoFrameTime(video, state.frame);
   if (seekableAt(video, want)) video.currentTime = want;
  }
  return;
 }

 const now = performance.now();
 const time = video.currentTime || 0;
 if (!clock.progressAt || (!video.seeking && Math.abs(time - clock.time) >= 0.001)) {
  clock.progressAt = now;
  clock.time = time;
 }
 if (!clock.recovered && !document.hidden &&
     (video.error?.code === 2 || now - clock.progressAt >= 4000)) {
  // Retry once per source; Refresh remains available if the network is down.
  setVideoSource(video, video.getAttribute('src'), true, true);
  return;
 }
 if (!ready || video.seeking) return;

 const native = videoNativeFps(video, data.poses.length);
 const rate = Math.max(0.0625, Math.min(16, playFps() / native));
 if (video.playbackRate !== rate && clock.unsupportedRate !== rate) {
  try { video.playbackRate = rate; }
  catch { clock.unsupportedRate = rate; }
 }
 if (video.paused || video.ended) {
  if (now >= clock.playAt && !clock.playPending) {
   clock.playAt = now + 500;
   clock.playPending = true;
   video.play().catch(() => {}).finally(() => { clock.playPending = false; });
  }
  return;
 }

 // Let native playback run through small timing differences and loop boundaries.
 const want = videoFrameTime(video, state.frame);
 const diff = Math.abs(time - want);
 const drift = Math.min(diff, Math.abs(video.duration - diff));
 if (video.readyState >= 3 && now >= clock.seekAt &&
     drift > Math.max(0.25, 1.5 / native) && seekableAt(video, want)) {
  clock.seekAt = now + 650;
  video.currentTime = want;
 }
}

function syncInputVideo() {
 if (!data || !data.poses || !data.poses.length) return;
 document.querySelectorAll(viewerVideos).forEach(pullVideo);
}

function viewToFollow(dx, dy, dz) {
 const rinv = matMM(matRy(-camera.ry), matRx(-camera.rx));
 return matMV(rinv, [dx, dy, dz, 0]);
}

const heldKeys = new Set();

function applyKeyboardFly(dt) {
 if (!heldKeys.size) return;
 let x = 0;
 let y = 0;
 let z = 0;
 const s = 1.5 * dt;
 if (heldKeys.has('KeyD')) x += s;
 if (heldKeys.has('KeyA')) x -= s;
 if (heldKeys.has('KeyE')) y -= s;
 if (heldKeys.has('KeyQ')) y += s;
 if (heldKeys.has('KeyW')) z += s;
 if (heldKeys.has('KeyS')) z -= s;
 const d = viewToFollow(x, y, z);
 camera.flyX = (camera.flyX || 0) + d[0];
 camera.flyY = (camera.flyY || 0) + d[1];
 camera.flyZ = (camera.flyZ || 0) + d[2];
 const maxFly = 40;
 const mag = Math.hypot(camera.flyX, camera.flyY, camera.flyZ);
 if (mag > maxFly) {
 const k = maxFly / mag;
 camera.flyX *= k;
 camera.flyY *= k;
 camera.flyZ *= k;
 }
 dirty = true;
}

let lastFlyTime = Date.now();

function tick() {
 window.requestAnimationFrame(tick);
 const now = Date.now();
 const dt = Math.min(0.05, (now - lastFlyTime) / 1000);
 lastFlyTime = now;
 if (!viewerVisible()) return;
 if (remaining_to_load > 0) {
 return;
 }
 applyKeyboardFly(dt);
 if (state.playing) {
 update(state);
 }
 if (dirty) {
 dirty = false;
 if (data) {
 if (camera.follow) {
 state.camera_frame = state.frame;
 } else {
 state.camera_frame = 0;
 }
 }
 draw(state);
 }
}

function addHandlers(canvas) {
 let dragging = false;
 let mode = 'rotate';
 let ox, oy, rx, ry, px, py;
 const speed = Math.PI/500;
 const minDistance = -8;
 const maxDistance = 24;

 canvas.addEventListener('contextmenu', (event) => event.preventDefault());
 canvas.addEventListener("pointerdown", (event) => {
 dragging = true;
 mode = (event.button === 2 || event.shiftKey) ? 'pan' : 'rotate';
 ox = event.clientX;
 oy = event.clientY;
 rx = camera.rx;
 ry = camera.ry;
 px = camera.panX || 0;
 py = camera.panY || 0;
 canvas.setPointerCapture(event.pointerId);
 });
 canvas.addEventListener("pointermove", (event) => {
 if (!dragging) return;
 const dx = event.clientX - ox;
 const dy = event.clientY - oy;
 if (mode === 'pan') {
 const s = Math.max(Math.abs(camera.distance), 0.2) * 0.0022;
 camera.panX = px + dx * s;
 camera.panY = py + dy * s;
 } else {
 camera.rx = rx + dy * speed;
 camera.ry = ry - dx * speed;
 }
 dirty = true;
 });
 canvas.addEventListener("pointerup", () => {
 dragging = false;
 });
 canvas.addEventListener("pointercancel", () => {
 dragging = false;
 });
 var wheel = function(e) {
 const wheelDeltaY = (typeof e.wheelDeltaY === 'number') ? e.wheelDeltaY : -(e.deltaY || 0);
 camera.zoom = 1;
 camera.distance = Math.max(minDistance, Math.min(maxDistance, camera.distance + 0.0005 * wheelDeltaY));
 dirty = true;
 e.preventDefault();
 e.stopPropagation();
 }
 canvas.addEventListener('wheel', wheel);
 const moveKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);
 function moveCode(e) {
 if (moveKeys.has(e.code)) return e.code;
 const k = e.key || '';
 if (k.length === 1) {
 const code = 'Key' + k.toUpperCase();
 if (moveKeys.has(code)) return code;
 }
 return '';
 }
 function typingTarget(e) {
 const el = e.target;
 const tag = (el && el.tagName) || '';
 if (tag === 'TEXTAREA') return true;
 if (tag === 'INPUT') {
 const type = (el.type || '').toLowerCase();
 return type !== 'range' && type !== 'button' && type !== 'checkbox';
 }
 return false;
 }
 document.addEventListener('keydown', (e) => {
 if (!viewerVisible() || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e)) return;
 const code = moveCode(e);
 if (code) {
 heldKeys.add(code);
 e.preventDefault();
 return;
 }
 if (handleKey(e.key, e.shiftKey)) {
 dirty = true;
 e.preventDefault();
 }
 });
 document.addEventListener('keyup', (e) => {
 const code = moveCode(e);
 if (code) heldKeys.delete(code);
 });
 window.addEventListener('blur', () => heldKeys.clear());
}

function incFrame(i) {
 setPlaying(false);
 state.frame = (state.frame + i + 2*data.poses.length) % data.poses.length;
 dirty = true;
 syncInputVideo();
 syncScrub();
}

function setPlaying(v) {
 state.playing = v;
 if (v) frame_time = Date.now();
 syncInputVideo();
}

function handleKey(key, shift) {
 switch (key) {
 case 'ArrowLeft': if (shift) { incFrame(-10); } else { incFrame(-1); }; return true;
 case 'ArrowRight': if (shift) { incFrame(10); } else { incFrame(1); }; return true;
 case ' ': setPlaying(!state.playing); return true;
 }
 return false;
}

function resize() {
 const dp = window.devicePixelRatio;
 state.size_factor = dp;
 const w = canvas.clientWidth * dp;
 const h = canvas.clientHeight * dp;
 if (!w || !h) return;
 canvas.width = w;
 canvas.height = h;
 gl.viewport(0, 0, w, h);
 cameraInternal.aspect_ratio = w/h;
 dirty = true;
}

function currentCmpMode() {
 const on = document.querySelector('[data-cmp].is-on');
 const mode = on && on.dataset.cmp;
 return mode === 'mask' ? 'mask' : 'depth';
}

function reloadVideos() {
 const img = document.querySelector('.load [data-scene].is-selected');
 const overlay = document.getElementById('input-video');
 if (overlay) {
  const src = (img && img.dataset.video) || overlay.getAttribute('src');
  if (src) setVideoSource(overlay, src, true);
 }
 const mode = currentCmpMode();
 document.querySelectorAll('.cmp-grid video').forEach((video) => {
  const next = video.dataset[mode] || video.getAttribute('src');
  if (next) setVideoSource(video, next, true);
 });
 syncInputVideo();
}

async function init() {
 canvas = document.getElementById('megaview');
 gl = canvas.getContext('webgl2', {antialias: false, alpha: false, preserveDrawingBuffer: true});
 if (!gl) {
 glFailed();
 return;
 }
 resize();

 gl.enable(gl.DEPTH_TEST);
 gl.depthFunc(gl.LEQUAL);
 gl.enable(gl.BLEND);
 gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

 const v = initShaders(vertexShaders, gl.VERTEX_SHADER);
 const f = initShaders(fragmentShaders, gl.FRAGMENT_SHADER);
 initPrograms(v, f, programs);
 initBuffers(buffers);
 addHandlers(canvas);
 observeViewer(canvas.closest('.mv-stage'));
 dirty = true;
 window.addEventListener('resize', resize);
 if (window.ResizeObserver) {
  new ResizeObserver(resize).observe(document.getElementById('interactive'));
 }
 window.requestAnimationFrame(tick);
 let camerasHidden = false;
 function pointsMode() {
 if (state.other_points !== 'points') return 'current';
 return state.reveal ? 'past' : 'all';
 }
 function applyCameraFollow() {
 const past = pointsMode() !== 'current';
 if (camerasHidden) {
 state.draw_frustum = false;
 state.other_frusta = false;
 state.image = 'empty';
 state.other_image = 'empty';
 } else {
 state.draw_frustum = true;
 state.other_frusta = past;
 state.image = 'image';
 state.other_image = past ? 'image' : 'empty';
 }
 }
 function syncPanel() {
 const pm = pointsMode();
 document.querySelectorAll('[data-points]').forEach((btn) => {
 btn.classList.toggle('is-on', btn.dataset.points === pm);
 });
 const hide = document.getElementById('cameras-hide');
 if (hide) hide.textContent = camerasHidden ? 'Show' : 'Hide';
 const pts = document.getElementById('point-size');
 const fr = document.getElementById('frusta-size');
 const mix = document.getElementById('mask-mix');
 const fps = document.getElementById('play-fps');
 const fpsVal = document.getElementById('play-fps-val');
 if (pts) pts.value = state.point_size;
 if (fr) fr.value = state.frustum_size;
 if (mix) mix.value = state.mask_mix;
 if (fps) fps.value = String(playFps());
 if (fpsVal) fpsVal.textContent = String(playFps());
 }
 function applyPoints(mode) {
 state.show_points = 'points';
 state.other_points = mode === 'current' ? 'no' : 'points';
 state.reveal = mode === 'past';
 applyCameraFollow();
 syncPanel();
 dirty = true;
 }
 function applySceneCompare(img) {
 const videos = document.querySelectorAll('.cmp-grid video');
 const labels = document.querySelectorAll('.cmp-grid .cmp-collabel');
 const grid = document.querySelector('.cmp-grid');
 const specs = [
 [img.dataset.cmpLeftDepth, img.dataset.cmpLeftMask, img.dataset.cmpLeftLabel],
 [img.dataset.cmpRightDepth, img.dataset.cmpRightMask, img.dataset.cmpRightLabel],
 ];
 if (grid) grid.classList.toggle('cmp-single', !specs[1][0]);
 videos.forEach((video, i) => {
 const spec = specs[i] || [];
 if (!spec[0]) {
 delete video.dataset.depth;
 delete video.dataset.mask;
 } else {
 video.dataset.depth = spec[0];
 video.dataset.mask = spec[1] || spec[0];
 }
 });
 labels.forEach((label, i) => {
 label.textContent = (specs[i] && specs[i][2]) || '';
 });
 applyCmpMode(cmpMode);
 }
 document.querySelector('.load').addEventListener('click', (event) => {
 const img = event.target.closest('[data-scene]');
 if (!img) return;
 loadScene(img.dataset.scene, img.dataset);
 document.querySelectorAll(viewerVideos).forEach((video) => {
  video.pause();
  resetVideoClock(video);
 });
 applyCameraFollow();
 applySceneCompare(img);
 const video = document.getElementById('input-video');
 if (video) {
 video.style.display = '';
 const toggle = document.getElementById('orig-video-toggle');
 if (toggle) toggle.textContent = 'Hide';
 setVideoSource(video, img.dataset.video || null);
 }
 document.querySelectorAll('.load [data-scene]').forEach((el) => {
 el.classList.toggle('is-selected', el === img);
 });
 syncPanel();
 });
 document.querySelectorAll('[data-points]').forEach((btn) => {
 btn.addEventListener('click', () => applyPoints(btn.dataset.points));
 });
 const hideCameras = document.getElementById('cameras-hide');
 if (hideCameras) {
 hideCameras.addEventListener('click', () => {
 camerasHidden = !camerasHidden;
 applyCameraFollow();
 syncPanel();
 dirty = true;
 });
 }
 const pts = document.getElementById('point-size');
 const fr = document.getElementById('frusta-size');
 const mix = document.getElementById('mask-mix');
 if (pts) pts.addEventListener('input', () => {
 state.point_size = +pts.value;
 state.other_point_size = +pts.value;
 dirty = true;
 });
 if (fr) fr.addEventListener('input', () => { state.frustum_size = +fr.value; dirty = true; });
 if (mix) mix.addEventListener('input', () => { state.mask_mix = +mix.value; dirty = true; });
 const fps = document.getElementById('play-fps');
 const fpsVal = document.getElementById('play-fps-val');
 if (fps) fps.addEventListener('input', () => {
  state.fps = Math.max(1, +fps.value || clipFps());
  if (fpsVal) fpsVal.textContent = String(state.fps);
  syncInputVideo();
 });
 const scrub = document.getElementById('play-scrub');
 if (scrub) {
 let resumePlaying = false;
 const beginScrub = () => {
 if (!scrubbing) resumePlaying = !!state.playing;
 scrubbing = true;
 setPlaying(false);
 };
 const endScrub = () => {
 if (!scrubbing) return;
 scrubbing = false;
 frame_time = Date.now();
 setPlaying(resumePlaying);
 };
 scrub.addEventListener('pointerdown', beginScrub);
 window.addEventListener('pointerup', endScrub);
 window.addEventListener('pointercancel', endScrub);
 scrub.addEventListener('input', () => {
 if (!scrubbing) resumePlaying = !!state.playing;
 scrubbing = true;
 setPlaying(false);
 seekFrame(+scrub.value);
 });
 }
 let cmpMode = 'mask';
 function applyCmpMode(mode) {
 cmpMode = mode === 'mask' ? 'mask' : 'depth';
 document.querySelectorAll('[data-cmp]').forEach((btn) => {
 btn.classList.toggle('is-on', btn.dataset.cmp === cmpMode);
 });
 document.querySelectorAll('.cmp-grid video').forEach((video) => {
 setVideoSource(video, video.dataset[cmpMode] || null);
 pullVideo(video);
 });
 }
 document.querySelectorAll('[data-cmp]').forEach((btn) => {
 btn.addEventListener('click', () => applyCmpMode(btn.dataset.cmp));
 });
 const toggle = document.getElementById('orig-video-toggle');
 if (toggle) {
 toggle.addEventListener('click', () => {
 const video = document.getElementById('input-video');
 if (!video) return;
 const hidden = video.style.display === 'none';
 video.style.display = hidden ? '' : 'none';
 toggle.textContent = hidden ? 'Hide' : 'Show';
 pullVideo(video);
 });
 }
 const reloadBtn = document.getElementById('reload-videos');
 if (reloadBtn) {
 reloadBtn.addEventListener('click', () => {
 const selected = document.querySelector('.load [data-scene].is-selected');
 if (selected && (remaining_to_load > 0 || sceneLoadFailed)) selected.click();
 else reloadVideos();
 });
 }
 document.querySelector('.load [data-scene]').click();
}

// Create the WebGL context on the first viewer visit and reuse it across navigation.
document.addEventListener('project:view', function openViewer({detail}) {
 if (detail.view !== 'interactive-viewer') return;
 document.removeEventListener('project:view', openViewer);
 init();
});

import * as THREE from 'three';
import { GakumasSceneStage } from './gakumas-scene.js';
import { addHallwayEnds, endX, endZ } from './exploration-hallway.js';
import { buildWalkSpace, createWalkSpace } from './scene-collision.js';
import { createRoamer, IDOL_RADIUS } from './exploration-roam.js';
import { loadExplorationIdol } from './exploration-idol.js';

const $ = selector => document.querySelector(selector);
const canvas = $('#view');
const scene = new THREE.Scene();
const stage = new GakumasSceneStage({ scene });
const camera = new THREE.PerspectiveCamera(64, 1, 0.025, 450);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil:true });
const keys = new Set();
const select = $('select');
let ends, drag, side = -1, x, z, yaw, pitch, ready = false, walk, catalog;
let idol, roamer, follow = true, paused = false;

function drawMap() {
    const ctx = $('#map').getContext('2d');
    ctx.clearRect(0,0,480,480);
    ctx.save();
    ctx.translate(240,240);
    const scale = ends ? 27 : 42;
    ctx.scale(scale, scale);
    if (ends) ctx.translate(-x,-z);
    else ctx.translate(1,0.35);
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const body of walk.bodies) {
        const color = { unity:'#ffba72', model:'#82caff', boundary:'#d8e3ea' }[body.source];
        ctx.beginPath();
        ctx.moveTo(...body.vertices[0]);
        for (const p of body.vertices) ctx.lineTo(...p);
        ctx.closePath();
        ctx.fillStyle = color + '44';
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(0.045, 2 * body.radius);
        if (body.vertices.length === 1) {
            ctx.arc(...body.vertices[0], body.radius, 0, Math.PI*2);
            ctx.lineWidth = 0.05;
        }
        ctx.fill();
        ctx.stroke();
    }
    if (roamer) {
        ctx.beginPath();
        ctx.moveTo(...roamer.position);
        for (const point of roamer.route) ctx.lineTo(...point);
        ctx.strokeStyle = '#ff9bbc';
        ctx.lineWidth = 0.07;
        ctx.setLineDash([0.13,0.11]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ff9bbc';
        ctx.beginPath();
        ctx.arc(...roamer.position,0.24,0,2*Math.PI);
        ctx.fill();
    }
    ctx.translate(x,z);
    ctx.rotate(yaw);
    ctx.fillStyle = '#a7f4d3';
    ctx.beginPath();
    ctx.arc(0,0,walk.radius,0,Math.PI*2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-0.18,-0.32);
    ctx.lineTo(0,-0.65);
    ctx.lineTo(0.18,-0.32);
    ctx.fill();
    ctx.restore();
}

function draw() {
    if (!ready) return;
    camera.position.set(x, 1.55, z);
    const target = new THREE.Vector3(Math.sin(yaw), Math.tan(pitch), -Math.cos(yaw)).add(camera.position);
    stage.root.localToWorld(camera.position);
    camera.lookAt(stage.root.localToWorld(target));
    renderer.render(scene, camera);
    if (!$('aside').hidden) drawMap();
}

function reset(direction = side) {
    side = direction;
    [x, z, yaw, pitch] = ends ? [side * 29.4, -10.61, side * Math.PI / 4, -0.08] : [0.37, 0, -Math.PI / 2, -0.12];
    $('#left').setAttribute('aria-pressed', side === -1);
    $('#right').setAttribute('aria-pressed', side === 1);
    if (ready) startRoaming();
    draw();
}

function startRoaming() {
    if (!idol) return;
    const start = ends ? [side*31.95,-13.16] : [0.22,-2.65];
    roamer = createRoamer(walk,start,[x,z]);
    roamer.paused = paused;
    idol.update(roamer,0,true);
    setFocus(true);
    aimAtIdol(1);
}

function setFocus(enabled) {
    follow = enabled;
    $('#follow').setAttribute('aria-pressed',follow);
}

function aimAtIdol(weight) {
    if (!follow || !roamer) return;
    const dx = roamer.position[0]-x, dz = roamer.position[1]-z;
    const turn = Math.atan2(dx,-dz)-yaw;
    yaw += Math.atan2(Math.sin(turn),Math.cos(turn))*weight;
    const distance = Math.hypot(dx,dz);
    const height = THREE.MathUtils.clamp(1.55-distance*0.23,0.86,1.36);
    pitch += (Math.atan2(height-1.55,distance)-pitch)*weight;
}

function compare(patched) {
    if (ends) ends.visible = patched;
    const id = stage.sidecar.scene;
    walk = buildWalkSpace(stage.gltf.scene, id, catalog.scenes[id], patched);
    if (!walk.clear(x,z) || (ends && patched && Math.abs(x)-z > endX-endZ)) reset();
    else if (roamer) {
        const [a,b] = roamer.position;
        if (patched && (Math.abs(a)-b > endX-endZ || !createWalkSpace(walk.bodies,IDOL_RADIUS).clear(a,b))) reset();
        else {
            roamer = createRoamer(walk,[a,b],[x,z]);
            roamer.paused = paused;
        }
    }
    $('#original').setAttribute('aria-pressed', !patched);
    $('#repaired').setAttribute('aria-pressed', patched);
    $('#location').textContent = ends ? (patched ? '走廊 · 补全' : '走廊 · 原始') : '教室 · 室内';
    draw();
}

async function load() {
    ready = false;
    roamer = null;
    keys.clear();
    $('nav').hidden = true;
    $('output').hidden = false;
    $('output').textContent = '正在加载场景…';
    try {
        const library = await (await fetch('./library.json')).json();
        if (!select.querySelector('optgroup')) {
            const variants = document.createElement('optgroup');
            variants.label = '教室 · 其他布局和时段';
            for (const entry of library.scenes) {
                if (!/^env_3d_(home|prod|adv)_classroom-/.test(entry.sourceScene)
                    || entry.sourceScene === 'env_3d_adv_classroom-00-00-noon') continue;
                variants.append(new Option(entry.name, entry.sourceScene));
            }
            select.append(variants);
        }
        const id = select.value.startsWith('env_3d_') ? select.value : 'env_3d_adv_' + select.value + '-noon';
        const local = await fetch('/api/local-library').then(r => r.ok && r.json());
        const base = local?.enabled ? '/library/file' : library.r2.baseUrl;
        catalog ??= await fetch('./scene-colliders.json').then(r => r.json());
        await stage.load(base + '/scenes/' + id + '/scene.json');
        ends = addHallwayEnds(stage.gltf.scene, id);
        if (!ends && select.value.startsWith('hallway')) throw new Error('走廊结构与样板不匹配');
        for (const button of document.querySelectorAll('#left,#right,#original,#repaired')) button.hidden = !ends;
        reset(-1);
        compare(true);
        if (!idol) {
            $('output').textContent = '正在加载咲季和行走动作…';
            try {
                idol = await loadExplorationIdol(stage,camera,library);
            } catch (error) {
                console.error(error);
                $('#status').textContent = '角色加载失败';
            }
        }
        $('#pause').hidden = $('#follow').hidden = !idol;
        startRoaming();
        ready = true;
        draw();
        $('output').hidden = true;
        $('nav').hidden = false;
    } catch (error) {
        $('output').textContent = '加载失败，请检查场景资源。' + error.message;
        $('nav').hidden = false;
    }
}

function move(forward, right) {
    if (!ready) return;
    const dx = forward * Math.sin(yaw) + right * Math.cos(yaw);
    const dz = -forward * Math.cos(yaw) + right * Math.sin(yaw);
    const next = walk.move(x, z, dx, dz);
    if (roamer && Math.hypot(next[0]-roamer.position[0],next[1]-roamer.position[1]) < 0.6) return;
    [x,z] = next;
    if (!roamer) draw();
}

function resize() {
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw();
}

select.onchange = load;
$('#reset').onclick = () => reset();
$('#left').onclick = () => reset(-1);
$('#right').onclick = () => reset(1);
$('#original').onclick = () => compare(false);
$('#repaired').onclick = () => compare(true);
$('#follow').onclick = () => setFocus(!follow);
$('#pause').onclick = () => {
    if (!roamer) return;
    paused = !paused;
    roamer.paused = paused;
    $('#pause').textContent = paused ? '继续漫游' : '暂停漫游';
};
$('#collisions').onclick = () => {
    $('aside').hidden = !$('aside').hidden;
    $('#collisions').setAttribute('aria-pressed', !$('aside').hidden);
    draw();
};
canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY];
    document.activeElement.blur();
};
canvas.onlostpointercapture = () => { drag = null; };
canvas.onpointermove = e => {
    if (!drag || !ready) return;
    setFocus(false);
    yaw += (e.clientX - drag[0]) * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - (e.clientY - drag[1]) * 0.004, -1.43, 1.43);
    drag = [e.clientX, e.clientY];
    draw();
};
canvas.onwheel = e => move(-Math.sign(e.deltaY) * 0.25, 0);
window.onkeydown = e => {
    if (!ready || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyR') reset();
    keys.add(e.code);
};
window.onkeyup = e => keys.delete(e.code);
window.onblur = () => keys.clear();
let last = 0;
function animate(now) {
    const dt = Math.min((now-last)/1000,0.08);
    const forward = keys.has('KeyW') - keys.has('KeyS');
    const right = keys.has('KeyD') - keys.has('KeyA');
    if (ready && (forward || right)) {
        const step = Math.min(now - last, 80) * 0.0026 / Math.hypot(forward, right);
        move(forward * step, right * step);
    }
    if (ready && roamer) {
        roamer.advance(dt,[x,z]);
        aimAtIdol(1-Math.exp(-dt*12));
        idol.update(roamer,dt);
        const text = paused ? '暂停中' : roamer.speed ? '散步中' : roamer.route.length ? '转身中' : '休息中';
        if ($('#status').textContent !== text) $('#status').textContent = text;
        draw();
    }
    last = now;
    requestAnimationFrame(animate);
}
window.onresize = resize;
resize();
requestAnimationFrame(animate);
load();

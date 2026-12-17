import { buildSceneList, filterSceneList } from './exploration-scene-list.js';
import { eyeHeight, moveView, standingHeight } from './exploration-scene-space.js';
import { createCampusMap } from './exploration-campus-map.js';
import { entryFor, nearbyDoor } from './exploration-doors.js';
import { placeView } from './sandbox/explore/session.js';
import { createExploreRuntime } from './sandbox/explore/runtime.js';
import { lessonFor } from './exploration-lesson-event.js';

const $ = id => document.getElementById(id);
const canvas = $('view');
const campusRow = {id:'campus',family:'campus',name:'学园连通地图',time:'白天'};
let campus, crowd, resources, entry, runtime, retrySelection;
const lifetime = new AbortController();
const {signal} = lifetime;
const campusMap = createCampusMap($('campusMap'), key => {
    if (!campus || !space) return;
    keys.clear();
    place(space.spawns[key]);
},signal);
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
const keys = new Set(), remembered = new Map(), urls = new Map();
const prototype = {
    'env_3d_adv_classroom-00-00-noon':'./exploration-visit.html',
    'env_3d_adv_courtyard-00-00-noon':'./exploration-visit.html?scene=courtyard',
};
const compact = matchMedia('(max-width:700px)');
let rows = [], results = [], group = '';
let current, space, pose, drag, last, toastTimer, frameId;

function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').hidden = true,2200);
}

function catalog(open) {
    $('catalog').hidden = !open;
    $('toggle').setAttribute('aria-expanded',open);
    if (open) highlight(true);
    else $('search').blur();
}

function highlight(scroll) {
    $('campus').setAttribute('aria-pressed',current === campusRow);
    let active;
    for (const button of $('list').querySelectorAll('[data-scene]')) {
        const selected = button.dataset.scene === current?.id;
        button.setAttribute('aria-pressed',selected);
        if (selected) active = button.parentElement.parentElement;
    }
    $('list').querySelector('.current')?.classList.remove('current');
    active?.classList.add('current');
    if (scroll) active?.scrollIntoView({block:'nearest'});
}

function button(text, handler) {
    const node = document.createElement('button');
    node.textContent = text;
    node.onclick = handler;
    return node;
}

function filter() {
    results = filterSceneList(rows,$('search').value,group);
    $('count').textContent = results.length === rows.length ? rows.length : results.length + ' / ' + rows.length;
    $('prev').disabled = $('next').disabled = !results.length;
    for (const item of $('groups').children) item.setAttribute('aria-pressed',item.dataset.group === group);
    const list = $('list');
    list.replaceChildren();
    list.scrollTop = 0;
    const families = new Map();
    for (const row of results) {
        if (!families.has(row.family)) {
            const line = document.createElement('div');
            const title = button(row.name,() => select(row));
            title.className = 'place';
            title.title = row.family;
            const times = document.createElement('span');
            line.append(title,times);
            list.append(line);
            families.set(row.family,times);
        }
        const time = button(row.time,() => select(row));
        time.dataset.scene = row.id;
        time.title = row.id;
        time.setAttribute('aria-label',row.name + ' · ' + row.time);
        families.get(row.family).append(time);
    }
    if (!results.length) {
        const empty = document.createElement('p');
        empty.textContent = '没有符合条件的场景';
        empty.append(document.createElement('br'),button('清除筛选',() => {
            $('search').value = group = '';
            filter();
        }));
        list.append(empty);
    }
    highlight(false);
}

function step(delta) {
    if (!results.length) return;
    const index = results.indexOf(current);
    select(results[index < 0 ? (delta > 0 ? 0 : results.length-1) : (index+delta+results.length)%results.length]);
}

function mode() {
    $('fly').setAttribute('aria-pressed',pose.fly);
    $('fly').textContent = pose.fly ? '飞行中' : '自由飞行';
    $('fly').disabled = !!space.flyOnly;
    $('hint').textContent = 'WASD 移动 · Shift 加速 · 拖动环视 · ' + (pose.fly ? 'Q 降 E 升' : 'V 飞行') + (campus ? ' · G 地图' : '') + ' · M 清单';
    runtime.resetHistory();
}

function place(saved) {
    pose = runtime.session.active.pose = placeView(space,saved);
    mode();
}

function toggleFlight() {
    if (!space || space.flyOnly) return;
    if (pose.fly) {
        const y = standingHeight(space,pose.x,pose.z,campus ? undefined : space.floor+eyeHeight);
        if (y == null) return toast('这里无法落地，按 R 回到起点');
        pose.y = y;
    }
    pose.fly = !pose.fly;
    mode();
}

function encodeView() {
    const url = new URL(location.href);
    const values = [pose.x,pose.y,pose.z,pose.yaw,pose.pitch];
    url.searchParams.set('view',values.map(n => +n.toFixed(5)).join(',') + ',' + Number(pose.fly));
    return url.href;
}

function decodeView(value) {
    if (!value) return;
    const fields = value.split(',').map(Number);
    if (fields.length !== 6 || !fields.every(n => Number.isFinite(n) && Math.abs(n) < 10000)) return;
    const [x,y,z,yaw,pitch,fly] = fields;
    return {x,y,z,yaw,pitch:clamp(pitch,-1.5,1.5),fly:!!fly};
}

function status(message, error = false) {
    $('loading').hidden = !message;
    $('message').textContent = message;
    document.querySelector('.spinner').hidden = error;
    $('retry').hidden = !error;
    $('reset').disabled = $('copy').disabled = !!message;
    if (message) $('fly').disabled = true;
}

function activeDoor() {
    if (!space || (!campus && !entry) || campusMap.isOpen() ||
        !$('catalog').hidden || $('roomPicker').open || $('linkDialog').open) return;
    return nearbyDoor(current.id,pose);
}

function updateDoor() {
    const door = activeDoor();
    const prompt = $('doorPrompt');
    const hidden = !door;
    if (prompt.hidden !== hidden) prompt.hidden = hidden;
    if (door) {
        const label = campus ? '进入' + door.name : '返回学园';
        if (prompt.lastElementChild.textContent !== label) prompt.lastElementChild.textContent = label;
    }
}

function useDoor() {
    const door = activeDoor();
    if (!door) return;
    if (!campus) return select(campusRow,{through:door});
    const enter = room => {
        const row = rows.find(row => row.id === room.id);
        if (!row) return toast('这个场景暂时无法打开');
        $('roomPicker').close();
        select(row,{through:door});
    };
    if (door.rooms.length === 1) return enter(door.rooms[0]);
    keys.clear();
    drag = null;
    $('rooms').replaceChildren(...door.rooms.map((room,i) => {
        const choice = button(room.name,() => enter(room));
        const key = document.createElement('kbd');
        key.textContent = i+1;
        choice.prepend(key);
        return choice;
    }));
    $('roomPicker').showModal();
    $('rooms').firstElementChild.focus();
}

// This cast is deliberately local to the preview. A sandbox host can
// supply its own saved roster without loading the preview patrols.
async function prepareCast({sceneId,scene,camera,output,pose,signal,colliders}) {
    const lesson = lessonFor(sceneId);
    if (sceneId !== 'campus' && !lesson) return;
    const {createCampusCrowd,prepareCampusCast} = await import('./exploration-campus-crowd.js');
    if (signal.aborted) return;
    const cast = prepareCampusCast({scene,camera,output,resources,view:pose,lesson});
    return {
        dispose:cast.dispose,
        attach:(campus,space)=>createCampusCrowd({campus,space,scene,camera,output,resources,cast,lesson,colliders,
            notify:toast,bubble:$('campusHello')}),
    };
}

function showView(row, view) {
    current = row;
    ({pose,space,entry} = view);
    campus = row === campusRow ? view.layer.stage : null;
    crowd = view.layer.crowd;
    $('returnCampus').hidden = !entry;
    $('campusMap').hidden = !campus;
    if (!campus) $('campusHello').hidden = true;
    campusMap.setRoster(campus ? crowd.actors : [],actor=>{
        keys.clear();
        place(crowd.visit(actor));
    });
    const name = entry?.rooms.find(room=>room.id===row.id)?.name || row.name;
    document.title = name + ' · ' + row.time + ' · 自由探索';
    $('name').textContent = name;
    $('name').title = row.id;
    $('time').textContent = row.time;
    $('story').hidden = !prototype[row.id];
    if (prototype[row.id]) $('story').href = prototype[row.id];
    status('');
    mode();
    highlight(true);
    updateHud();
}

function restoreView() {
    const view = runtime.session.active;
    if (view) showView(current,view);
    return !!view;
}

async function select(row, {initial = false, through} = {}) {
    if (!row || signal.aborted) return;
    if (through || row === campusRow || (!initial && compact.matches)) catalog(false);
    $('search').blur();
    if (current === row && space) return;
    if (space) remembered.set(current.family,{...pose});
    campusMap.close();
    $('campusMap').hidden = $('campusHello').hidden = $('doorPrompt').hidden = true;
    $('story').hidden = true;
    entry = row === campusRow ? null : through;
    $('returnCampus').hidden = !entry;
    space = pose = drag = null;
    keys.clear();
    const url = new URL(location.href);
    const shared = initial && decodeView(url.searchParams.get('view'));
    status('正在加载' + row.name + '…');
    let view;
    try {
        view = await runtime.session.open({
            sceneId:row.id, via:through?.key,
            pose:shared || (!through && remembered.get(row.family)),
        });
    } catch (error) {
        if (signal.aborted) return;
        console.error(row.id,error);
        if (restoreView()) {
            toast('无法进入' + row.name + '，已回到原地');
        } else {
            retrySelection = () => select(row,{initial,through});
            $('position').textContent = '加载失败';
            status('暂时无法打开' + row.name + '，可重试或选择其他场景。',true);
        }
        return;
    }
    if (!view || signal.aborted || view !== runtime.session.active || runtime.session.loading) return;
    retrySelection = null;
    url.searchParams.set('scene',row.id);
    if (view.entry) url.searchParams.set('via',view.entry.key);
    else url.searchParams.delete('via');
    if (!shared) url.searchParams.delete('view');
    history.replaceState(null,'',url);
    showView(row,view);
    if (space.flyOnly) toast('当前为自由飞行，Q 降低，E 升高');
}

let aoEnabled = true;
function toggleAO() {
    aoEnabled = !aoEnabled;
    $('ao').setAttribute('aria-pressed',aoEnabled);
    runtime?.setAO(aoEnabled);
    toast('环境光遮蔽已' + (aoEnabled ? '开启' : '关闭'));
}

function updateHud(progress) {
    updateDoor();
    const {x,y,z,yaw} = pose;
    if (campus) campusMap.update(pose);
    if (crowd) {
        const label = progress || current.time;
        if ($('time').textContent!==label) $('time').textContent = label;
    }
    const bearing = (Math.round(yaw*180/Math.PI)%360 + 360)%360;
    const text = 'X ' + x.toFixed(2) + '  Y ' + y.toFixed(2) + '  Z ' + z.toFixed(2) + '  ' + bearing + '°';
    if ($('position').textContent !== text) $('position').textContent = text;
}

function frame(now) {
    const dt = Math.min(0.08,(now-(last || now))/1000);
    last = now;
    if (space) {
        const f = keys.has('KeyW')-keys.has('KeyS');
        const r = keys.has('KeyD')-keys.has('KeyA');
        const u = pose.fly ? keys.has('KeyE')-keys.has('KeyQ') : 0;
        if (f || r || u) {
            const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
            const speed = campus ? (pose.fly ? (fast ? 32 : 8) : (fast ? 10 : 3.5))
                                 : (pose.fly ? (fast ? 15 : 5) : (fast ? 5 : 2.4));
            const stride = dt * speed / Math.hypot(f,r,u);
            moveView(space,pose,f*stride,r*stride,u*stride);
        }
        updateHud(runtime.frame(dt,!campusMap.isOpen() && $('catalog').hidden && !$('roomPicker').open));
    }
    frameId = requestAnimationFrame(frame);
}

function clearInput() {
    keys.clear();
    drag = null;
}

function pause() {
    clearInput();
    cancelAnimationFrame(frameId);
    frameId = last = undefined;
}

function resume() {
    if (!runtime || signal.aborted || document.hidden || frameId !== undefined) return;
    runtime.resize();
    runtime.resetHistory();
    frameId = requestAnimationFrame(frame);
}

canvas.onpointerdown = e => {
    if (!space) return;
    document.activeElement.blur();
    canvas.setPointerCapture(e.pointerId);
    drag = [e.clientX,e.clientY];
};
canvas.onpointermove = e => {
    if (!drag || !space) return;
    pose.yaw += (e.clientX-drag[0]) * 0.004;
    pose.pitch = clamp(pose.pitch-(e.clientY-drag[1])*0.004,-1.5,1.5);
    drag = [e.clientX,e.clientY];
};
canvas.onlostpointercapture = () => drag = null;
canvas.onwheel = e => {
    if (space && !e.ctrlKey) moveView(space,pose,-Math.sign(e.deltaY)*0.32,0);
};
window.addEventListener('keydown',e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ($('roomPicker').open) {
        if (!e.repeat && /^[1-4]$/.test(e.key)) $('rooms').children[Number(e.key)-1]?.click();
        return;
    }
    if ($('linkDialog').open) return;
    if (e.code === 'Escape' && runtime?.session.loading && runtime.session.active) {
        runtime.session.cancel();
        restoreView();
        return;
    }
    if (e.target === $('search')) {
        if (e.key === 'Enter' && !e.isComposing) select(results[0]);
        if (e.key === 'Escape' && !$('search').value) catalog(false);
        return;
    }
    if (!e.repeat) {
        if (e.code === 'KeyE' && !pose?.fly) return useDoor();
        if (e.code === 'KeyM') catalog($('catalog').hidden);
        if (e.code === 'KeyG' && campus && space) {
            if (compact.matches) catalog(false);
            campusMap.toggle();
        }
        if (e.code === 'Escape') { catalog(false); campusMap.close(); }
        if (e.code === 'KeyR' && space) place();
        if (e.code === 'KeyV') toggleFlight();
        if (e.code === 'KeyO') toggleAO();
        if (e.code === 'BracketLeft') step(-1);
        if (e.code === 'BracketRight') step(1);
    }
    keys.add(e.code);
},{signal});
window.addEventListener('keyup',e => keys.delete(e.code),{signal});
window.addEventListener('blur',clearInput,{signal});
window.addEventListener('resize',() => runtime?.resize(),{signal});
document.addEventListener('visibilitychange',() => document.hidden ? pause() : resume(),{signal});
window.addEventListener('pageshow',resume,{signal});
window.addEventListener('pagehide',event => {
    pause();
    if (event.persisted) return;
    lifetime.abort();
    clearTimeout(toastTimer);
    runtime?.dispose();
},{signal});
$('search').onfocus = () => keys.clear();
$('search').oninput = filter;
$('toggle').onclick = () => catalog($('catalog').hidden);
$('campus').onclick = () => { if (runtime) select(campusRow); };
$('doorPrompt').onclick = useDoor;
$('returnCampus').onclick = () => { if (entry) select(campusRow,{through:entry}); };
$('fly').onclick = toggleFlight;
$('ao').onclick = toggleAO;
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('reset').onclick = () => { if (space) place(); };
$('retry').onclick = () => retrySelection ? retrySelection() : location.reload();
$('copy').onclick = async () => {
    const link = encodeView();
    try {
        await navigator.clipboard.writeText(link);
        toast('已复制当前场景、位置和朝向的链接');
    } catch {
        $('link').value = link;
        $('linkDialog').showModal();
        $('link').select();
    }
};

async function start() {
    catalog(!compact.matches);
    const json = async url => {
        const response = await fetch(url,{signal});
        if (!response.ok) throw new Error(url + ' ' + response.status);
        return response.json();
    };
    const [manifest,library,local,shapes,extras] = await Promise.all([
        json('./resource-manifest.json'),json('./library.json'),json('/api/local-library').catch(() => null),
        json('./scene-colliders.json'),json('./exploration-local-stages.json').catch(() => ({})),
    ]);
    const base = local?.enabled ? '/library/file' : library.r2.baseUrl;
    resources = {base,library,manifest};
    for (const [key,entry] of Object.entries(manifest.scenes)) urls.set(entry.name,base+'/'+key);
    // Extra performance exports are optional and not part of the R2 packs.
    await Promise.all(Object.entries(extras).map(async ([id,url]) => {
        if (urls.has(id)) return;
        const head = await fetch(url,{method:'HEAD',signal}).catch(() => null);
        if (head?.ok && head.headers.get('content-type')?.includes('json')) urls.set(id,url);
    }));
    if (signal.aborted) return;
    rows = buildSceneList(urls.keys());
    for (const value of new Set(['',...rows.map(row => row.group)])) {
        const node = button(value || '全部',() => { group = value; filter(); });
        node.dataset.group = value;
        $('groups').append(node);
    }
    filter();
    runtime = createExploreRuntime({canvas,urls,colliders:shapes.scenes,status,prepareCast});
    runtime.setAO(aoEnabled);
    resume();
    const params = new URL(location.href).searchParams;
    const id = params.get('scene');
    const requested = id === 'campus' ? campusRow : rows.find(row => row.id === id);
    if (id && !requested && id !== 'entrance') toast('未找到这个版本，已打开学园正门');
    await select(requested || rows[0],{initial:true,through:entryFor(id,params.get('via'))});
}

start().catch(error => {
    if (signal.aborted) return;
    status('场景预览启动失败，请检查资源服务和 WebGL。',true);
    console.error(error);
});

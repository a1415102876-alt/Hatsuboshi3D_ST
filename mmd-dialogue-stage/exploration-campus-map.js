// The same 1000 × 550 coordinates as sandbox/sandbox-map-regions.js. The
// drawing is oblique, with a different scale at each end of the campus.
// Control points: world X,Z → drawing X,Y. Match the actual paths, e.g. the
// hall's entrance rather than its roof and both ends of the river crossing.
const places = [
    ['toschool', '正门', 'left', [1, 0, 533, 496]],
    ['courtyard', '中庭', 'above', [1, -108, 675, 326]],
    ['rooftop', '天台', 'left', [77.3, -73, 713, 423]],
    ['schoolgarden', '花园', 'right', [100, -94, 797, 386]],
    ['ground', '操场', 'left', [-169, -85, 322, 312]],
    ['hallexterior', '礼堂', 'above', [-119, -216, 511, 176]],
];
const anchors = [
    ...places.map(([, , , point]) => point),
    [-35, -138, 648, 303], [-83.34, -182, 606, 213],
    [-149, -242, 518, 124],
    [-126.5, -90, 361, 326], [-84, -95, 400, 340],
    [115, -107, 844, 359], [115, -81, 817, 427],
    [54, -99, 724, 353],
];

// Moving least squares: fit a local affine transform around the camera.
// A single rotation would send the arrow off the bridge or across a building.
function project(x, z) {
    let weight = 0, cx = 0, cz = 0, u = 0, v = 0;
    let xx = 0, xz = 0, zz = 0, xu = 0, xv = 0, zu = 0, zv = 0;
    for (const [px, pz, mx, my] of anchors) {
        const dx = px - x, dz = pz - z;
        const w = 1 / (dx * dx + dz * dz + 0.01) ** 2;
        weight += w;
        cx += w * dx;
        cz += w * dz;
        u += w * mx;
        v += w * my;
        xx += w * dx * dx;
        xz += w * dx * dz;
        zz += w * dz * dz;
        xu += w * dx * mx;
        xv += w * dx * my;
        zu += w * dz * mx;
        zv += w * dz * my;
    }
    // Evaluate the fitted transform at the origin (camera-relative X,Z = 0,0).
    const a = xx * zz - xz * xz, b = cz * xz - cx * zz, c = cx * xz - cz * xx;
    const scale = weight * a + cx * b + cz * c;
    return [(a * u + b * xu + c * zu) / scale, (a * v + b * xv + c * zv) / scale];
}

export function campusMapPose({ x, z, yaw = 0 }) {
    const [u, v] = project(x, z);
    const dx = 2 * Math.sin(yaw), dz = -2 * Math.cos(yaw);
    const [fx, fy] = project(x + dx, z + dz);
    const [bx, by] = project(x - dx, z - dz);
    return {
        x: Math.max(15, Math.min(985, u)),
        y: Math.max(15, Math.min(535, v)),
        angle: Math.atan2(fx - bx, by - fy),
    };
}

export function campusLocation({ x, y = 0, z }) {
    if (Math.hypot(x - 1, z + 108) <= 47) return '中庭';
    if (z < -182 || x < -83 && z < -169) return '礼堂';
    if (x < -32 && x >= -84 && Math.abs(z + 138 - (x + 35) * 44 / 48.34) < 8) return '连桥';
    if (x < -80 && z < -24) return '操场';
    if (x > 60 && x < 94 && z > -99 && z < -44 && y >= 12.8) return '天台';
    if (x >= 94 && z < -55) return '花园';
    if (x > 60 && z < -43) return '校舍';
    if (z > -24) return '正门';
    return '校园大道';
}

function pin(element, x, y) {
    element.style.left = x / 10 + '%';
    element.style.top = y / 5.5 + '%';
}

export function createCampusMap(container, onTravel, signal) {
    container.classList.add('campus-map');
    container.innerHTML = `
        <button type="button" class="campus-toggle paper" aria-expanded="false" aria-controls="campusPanel">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
            <span>正门</span>校园地图
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div id="campusPanel" class="campus-panel paper" role="region" aria-label="校园地图" hidden>
            <div class="campus-plan">
                <img src="./assets/maps/Gakuen.png" width="3036" height="1672" loading="lazy" draggable="false" alt="初星学园鸟瞰图">
                <svg class="campus-cursor" viewBox="0 0 24 24" role="img" aria-label="当前位置与朝向"><path d="M12 2 21 22 12 18 3 22Z"/></svg>
            </div>
            <div class="campus-caption"><span>你的位置</span>各处步行可达，点击地名快速前往</div>
            <div class="campus-routes">中庭四角下楼 · 沿桥前往礼堂 · 校舍西侧上天台</div>
            <section class="campus-roster" hidden></section>
        </div>`;
    const trigger = container.querySelector('.campus-toggle');
    const label = trigger.querySelector('span');
    const panel = container.querySelector('.campus-panel');
    const plan = container.querySelector('.campus-plan');
    const arrow = container.querySelector('.campus-cursor');
    const roster = container.querySelector('.campus-roster');
    const activities = new Map();
    function setRoster(actors,visit) {
        roster.replaceChildren();
        activities.clear();
        roster.hidden = !actors.length;
        if (!actors.length) return;
        const caption = document.createElement('div');
        caption.className = 'campus-caption';
        const title = document.createElement('strong');
        title.textContent = '在校偶像 · '+actors.length;
        caption.append(title,'点击名字前往她身边');
        roster.append(caption);
        for (const [key,name] of places) {
            const row = document.createElement('div');
            row.textContent = name;
            for (const actor of actors.filter(a=>a.zone===key)) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.textContent = actor.name;
                const activity = document.createElement('small');
                activities.set(actor,activity);
                btn.append(activity);
                btn.onclick = () => { close(); visit(actor); };
                row.append(btn);
            }
            roster.append(row);
        }
    }
    let pose = { x: 1, z: 0 }, current = '', previous = '';
    const buttons = places.map(([key, name, side, [, , x, y]]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'campus-point ' + side;
        button.dataset.place = key;
        button.title = '前往' + name;
        const text = document.createElement('span');
        text.textContent = name;
        button.append(text);
        pin(button, x, y);
        button.onclick = () => {
            close();
            onTravel(key);
        };
        plan.append(button);
        return button;
    });
    function update(next) {
        pose = next;
        const name = campusLocation(pose);
        if (current !== name) {
            label.textContent = current = name;
            for (const button of buttons) {
                if (button.textContent === name) button.setAttribute('aria-current', 'location');
                else button.removeAttribute('aria-current');
            }
        }
        if (panel.hidden) return;
        for (const [actor,caption] of activities) {
            const text = actor.waving ? '打招呼' : actor.activity || (actor.mode==='walk' ? '散步' : '休息');
            if (caption.textContent!==text) caption.textContent = text;
        }
        const state = [pose.x, pose.z, pose.yaw].join('/');
        if (state === previous) return;
        previous = state;
        const { x, y, angle } = campusMapPose(pose);
        pin(arrow, x, y);
        arrow.style.transform = `translate(-50%,-50%) rotate(${angle}rad)`;
    }
    function open() {
        panel.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        update(pose);
    }
    function close() {
        if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true });
        panel.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
    }
    function toggle() {
        if (panel.hidden) open();
        else close();
    }
    trigger.onclick = toggle;
    container.addEventListener('keydown', event => {
        if (event.key === 'Escape') close();
    },{signal});
    return { update, open, close, toggle, setRoster, isOpen:()=>!panel.hidden };
}

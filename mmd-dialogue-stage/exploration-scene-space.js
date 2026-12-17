import { Box3, Matrix4, Vector3 } from './vendor/three/build/three.module.js';
import { buildWalkSpace } from './scene-collision.js';
import { buildCourtyardSpace } from './exploration-courtyard-space.js';
import { addHallwayEnds } from './exploration-hallway.js';
import { buildEntranceSpace } from './exploration-entrance.js';

export const eyeHeight = 1.55;

export function standingHeight(space, x, z, y) {
    if (space.sample) {
        const h = space.sample(x,z,y == null ? undefined : y-eyeHeight);
        return h == null ? null : h+eyeHeight;
    }
    if (space.flyOnly || !space.clear(x,z)) return null;
    const h = space.ground ? space.ground(x,z,y-eyeHeight) : space.floor;
    return h == null ? null : h + eyeHeight;
}

export function moveView(space, pose, forward, right, rise = 0) {
    const dx = forward*Math.sin(pose.yaw) + right*Math.cos(pose.yaw);
    const dz = -forward*Math.cos(pose.yaw) + right*Math.sin(pose.yaw);
    if (pose.fly) {
        pose.x += dx;
        pose.z += dz;
        pose.y += rise;
        return;
    }
    const steps = Math.ceil(Math.hypot(dx,dz) / 0.12);
    if (space.sample) {
        const advance = (x,z) => {
            const y = standingHeight(space,x,z,pose.y);
            if (y == null || (space.clearStep && !space.clearStep(pose,x,y,z))) return false;
            Object.assign(pose,{x,y,z});
            return true;
        };
        for (let i=0; i<steps; ++i) {
            const x = pose.x+dx/steps, z = pose.z+dz/steps;
            if (!advance(x,z) && !(dx && advance(x,pose.z)) && !(dz && advance(pose.x,z))) break;
        }
        return;
    }
    for (let i = 0; i < steps; ++i) {
        const [x,z] = space.move(pose.x,pose.z,dx/steps,dz/steps);
        const y = standingHeight(space,x,z,pose.y);
        if (y == null || (space.clearStep && !space.clearStep(pose,x,y,z))) break;
        Object.assign(pose,{x,y,z});
    }
}

// The dialogue camera and actor are in the original glTF coordinates.
// In particular the riverbank and many stages are far from the origin.
export function layoutView(layout) {
    const { position, forward } = layout.camera;
    const [x, y, z] = position;
    const [dx, dy, dz] = forward;
    const yaw = Math.atan2(dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    return { x, y, z, yaw, pitch };
}

// Project near-horizontal triangles once. A top-down lookup then costs
// only the triangles in the current cell, including at the edge of a set.
export function indexGround(root, floor) {
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert();
    const transform = new Matrix4(), box = new Box3();
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), normal = new Vector3();
    const cells = new Map(), large = [];
    const cell = n => Math.floor(n / 3);
    const key = (i, j) => i * 65536 + j;
    root.traverseVisible(mesh => {
        if (!mesh.isMesh || mesh.isSkinnedMesh || /farbg|shielding|grass|flower|cloud|decal|water|_river$|_LOD[1-9]/i.test(mesh.name)) return;
        const { geometry } = mesh;
        transform.multiplyMatrices(inverse, mesh.matrixWorld);
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        box.copy(geometry.boundingBox).applyMatrix4(transform);
        if (box.max.y < floor - 1 || box.min.y > floor + 2) return;
        const { index, attributes: { position } } = geometry;
        const vertex = (v, i) => v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(transform);
        for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) {
            vertex(a, i);
            vertex(b, i + 1);
            vertex(c, i + 2);
            if (Math.min(a.y,b.y,c.y) > floor + 2 || Math.max(a.y,b.y,c.y) < floor - 1) continue;
            const x0 = cell(Math.min(a.x,b.x,c.x)), x1 = cell(Math.max(a.x,b.x,c.x));
            const z0 = cell(Math.min(a.z,b.z,c.z)), z1 = cell(Math.max(a.z,b.z,c.z));
            b.sub(a);
            c.sub(a);
            normal.crossVectors(b,c);
            if (Math.abs(normal.y) < 1e-6 || normal.y ** 2 < 0.8 * normal.lengthSq()) continue;
            const tri = { a:a.clone(), b:b.clone(), c:c.clone(), det:-normal.y };
            if ((x1-x0+1)*(z1-z0+1) > 256) {
                large.push(tri);
                continue;
            }
            for (let j = x0; j <= x1; ++j) for (let k = z0; k <= z1; ++k) {
                const id = key(j,k);
                if (!cells.has(id)) cells.set(id, []);
                cells.get(id).push(tri);
            }
        }
    });
    return (x, z, expected = floor, tolerance = 0.23) => {
        let height = null;
        for (const bucket of [cells.get(key(cell(x),cell(z))), large]) {
            if (!bucket) continue;
            for (const { a,b,c,det } of bucket) {
                const u = ((x-a.x)*c.z - (z-a.z)*c.x) / det;
                const v = (b.x*(z-a.z) - b.z*(x-a.x)) / det;
                if (u < -1e-5 || v < -1e-5 || u+v > 1.00001) continue;
                const h = a.y + u*b.y + v*c.y;
                if (Math.abs(h-expected) > tolerance) continue;
                height = h;
                tolerance = Math.abs(h-expected);
            }
        }
        return height;
    };
}

function walkableGround(root, floor) {
    const surface = indexGround(root,floor);
    return (x,z,expected,tolerance) => {
        const h = surface(x,z,expected,tolerance);
        if (h == null || Math.abs(h-floor) > 0.8) return null;
        // Vertical walls stop walking in from the side, but a fixed camera
        // or a flying visitor can also start inside a desk or closed box.
        return surface(x,z,h+0.94,0.71) == null ? h : null;
    };
}

// Prefer a clear view near the exported camera. Some fixed shots put that
// camera inside a desk or even outside the room, so also try the actor mark.
function landing(walk, ground, floor, anchors, yaw) {
    let best = null, score = -Infinity;
    for (const [cx, , cz] of anchors) {
        for (let ring = 0; ring <= 8; ++ring) {
            const count = Math.max(1, ring * 6);
            for (let i = 0; i < count; ++i) {
                const a = i * Math.PI * 2 / count;
                const x = cx + Math.sin(a)*ring*0.4, z = cz - Math.cos(a)*ring*0.4;
                if (!walk.clear(x,z)) continue;
                const y = ground(x,z,floor,0.38);
                if (y == null) continue;
                let open = 0;
                for (let j = 0; j < 8; ++j) {
                    const dir = yaw + j * Math.PI / 4;
                    const dx = Math.sin(dir), dz = -Math.cos(dir);
                    for (const step of [0.36, 0.75, 1.25]) {
                        const px = x+dx*step, pz = z+dz*step;
                        if (!walk.clear(px,pz) || ground(px,pz,y) == null) break;
                        open += j === 0 ? 3 : 1;
                    }
                }
                const rank = open - ring - 4 * Math.abs(y-floor);
                if (rank > score && open >= 3) {
                    score = rank;
                    best = { x, y:y+eyeHeight, z, yaw, pitch:-0.09 };
                }
                if (rank >= 24) return best;
            }
            if (score >= 19) break;
        }
        if (score >= 19) break;
    }
    return best;
}

// Fixed-camera sets sometimes end just outside the shot. Start facing the
// built side of the set or the stage deck instead of the empty backdrop.
// [x, floor, z, yaw] in local metres and radians, shared across time of day.
const entryPoints = {
    'prod_rooftop-01-00': [3,0,6,2.28],
    'prod_courtyard-01-00': [4,0,2,1.1],
    'prod_schoolgarden-01-01': [-5,0,-10,-0.24],
    'adv_dormterrace-00-01': [14.4,0,12.6,-1.4],
    'adv_rooftop-00-01': [11.1,0,3.6,Math.PI],
    'adv_seats-00-00': [0,1.09,-3.1,2.36],
    'live_ssmk001-00': [0,0,32,0],
    'live_jsna004-00': [0,0,3,0],
    'live_unit004-00': [0,1.2,3,0],
    'live_unit005-00': [0,1.2,3,0],
    'live_unit006-00': [0,1.2,3,0],
    'live_kcna001-00': [0,2,-2,0],
    'live_kcna004-00': [0,2,-2,0],
};

export function buildSceneSpace(stage, shapes = []) {
    const { sidecar, gltf, layoutId } = stage;
    const id = sidecar.scene, root = gltf.scene;
    const entrance = buildEntranceSpace(root,id,shapes);
    if (entrance) return entrance;
    const layout = sidecar.layouts[layoutId];
    const view = layoutView(layout);
    const actor = layout.actors?.[0]?.position;
    const camera = layout.camera.position;
    const anchors = actor ? [camera, actor] : [camera];
    let floor = actor?.[1] ?? view.y - eyeHeight;
    // Some overview shots use the centre of the full model bounds.
    if (/^env_3d_adv_(ground|hallexterior)-/.test(id)) floor = 0;
    const overview = layoutId === 'overview';
    const entry = entryPoints[id.slice('env_3d_'.length,id.lastIndexOf('-'))];
    if (entry) {
        floor = entry[1];
        anchors.unshift(entry);
    } else if (overview && Math.abs(floor) > 3) {
        floor = 0;
        anchors.unshift([0,0,3], [0,0,0]);
    }
    if (/^env_3d_adv_courtyard-00-00-/.test(id)) {
        const walk = buildCourtyardSpace(root,shapes);
        const spawn = { x:0, y:eyeHeight, z:14, yaw:0, pitch:-0.05 };
        if (walk.clear(spawn.x,spawn.z)) return { ...walk, floor:0, spawn };
    }
    const hallway = addHallwayEnds(root,id);
    if (hallway || /^env_3d_(adv|home|prod)_classroom-/.test(id)) {
        floor = 0;
        if (hallway) anchors.unshift([-29.4,0,-10.61]);
        else anchors.unshift([-2.78,0,-4.5]);
    }
    const ground = walkableGround(root,floor);
    for (const [x,,z] of anchors) {
        const h = ground(x,z,floor,0.58);
        if (h != null) { floor = h; break; }
    }
    const walk = buildWalkSpace(root,id,shapes,true,floor,true);
    const yaw = hallway ? Math.PI * 0.75 : /_classroom-/.test(id) ? Math.PI - 0.32 : entry?.[3] ?? view.yaw;
    const spawn = landing(walk,ground,floor,anchors,yaw);
    if (!spawn && overview && Math.abs(floor) > 0.38) {
        const centre = walkableGround(root,0);
        const level = buildWalkSpace(root,id,shapes,true,0,true);
        const mark = landing(level,centre,0,[[0,0,3],[0,0,0]],0);
        if (mark) return { ...level, ground:centre, floor:0, spawn:mark };
    }
    // A backdrop without a walkable surface is still useful from the
    // original camera. Never drop a player at an unchecked (0,0,0).
    return { ...walk, ground, floor, spawn:spawn || view, flyOnly:!spawn };
}

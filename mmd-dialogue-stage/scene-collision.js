// Static walking on a level floor, in glTF metres. Project solids intersecting
// the player's height onto XZ. Points, line segments and convex polygons share
// the same distance test, with an optional radius for spheres and capsules.
import { Box3, Matrix4, Vector3 } from './vendor/three/build/three.module.js';

export const WALK_RADIUS = 0.26;
const EPS = 1e-7;

function hull(points) {
    const sorted = points.slice().sort(([x,z], [u,v]) => x-u || z-v);
    const unique = sorted.filter(([x,z], i) => !i || x !== sorted[i-1][0] || z !== sorted[i-1][1]);
    if (unique.length < 3) return unique;
    function chain(list) {
        const out = [];
        for (const p of list) {
            while (out.length > 1) {
                const a = out.at(-2), b = out.at(-1);
                if ((b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0]) > EPS) break;
                out.pop();
            }
            out.push(p);
        }
        out.pop();
        return out;
    }
    return [...chain(unique), ...chain(unique.reverse())];
}

function footprint(points, label, source, radius = 0) {
    const vertices = hull(points);
    const xs = vertices.map(p => p[0]), zs = vertices.map(p => p[1]);
    return { vertices, radius, label, source,
        x0: Math.min(...xs) - radius, x1: Math.max(...xs) + radius,
        z0: Math.min(...zs) - radius, z1: Math.max(...zs) + radius };
}

export function projectCollider(shape, floor = 0, height = 1.72) {
    let points, radius = 0;
    if (shape.type === 'box') {
        points = [shape.center];
        for (const axis of shape.halfAxes) {
            points = points.flatMap(p => [-1, 1].map(sign => p.map((n, i) => n + sign * axis[i])));
        }
    } else if (shape.type === 'mesh') {
        // For the exported piano and microphone, block the outer footprint.
        points = shape.vertices;
    } else if (shape.type === 'capsule' || shape.type === 'sphere') {
        points = shape.type === 'sphere' ? [shape.center] : [shape.start, shape.end];
        radius = shape.radius;
    } else return null;
    if (!points.length || !points.some(p => p[1]+radius > floor+0.08)
        || !points.some(p => p[1]-radius < floor+height)) return null;
    return footprint(points.map(([x,,z]) => [x,z]), shape.path, 'unity', radius);
}

// Compute a separating vector from the closest point on the boundary. A
// counter-clockwise polygon has its interior to the left of every edge.
function penetration(body, x, z, radius) {
    if (x < body.x0-radius || x > body.x1+radius || z < body.z0-radius || z > body.z1+radius) return null;
    const points = body.vertices;
    const required = radius + body.radius;
    let inside = points.length > 2, best = Infinity, nx = 0, nz = 0;
    for (let i = 0; i < points.length; i++) {
        const [ax,az] = points[i], [bx,bz] = points[(i+1) % points.length];
        const vx = bx-ax, vz = bz-az, length2 = vx*vx + vz*vz;
        if (vx*(z-az) - vz*(x-ax) < 0) inside = false;
        const t = length2 ? Math.max(0, Math.min(1, ((x-ax)*vx + (z-az)*vz) / length2)) : 0;
        const dx = x-ax-t*vx, dz = z-az-t*vz;
        const d = Math.hypot(dx,dz);
        if (d < best) {
            best = d;
            nx = d > EPS ? dx/d : length2 ? vz/Math.sqrt(length2) : 1;
            nz = d > EPS ? dz/d : length2 ? -vx/Math.sqrt(length2) : 0;
        }
    }
    if (!inside && best >= required-EPS) return null;
    const shift = inside && best > EPS ? -required-best : required-best;
    return [nx*shift, nz*shift];
}

export function createWalkSpace(bodies, radius = WALK_RADIUS) {
    if (!(radius > 0) || !Number.isFinite(radius)) throw new RangeError('Invalid walk radius');
    // Index expanded bounds, so a point query needs only the current 2 m cell.
    const cells = new Map(), large = [];
    const key = (x,z) => x + ',' + z;
    for (const body of bodies) {
        const x0 = Math.floor((body.x0-radius)/2), x1 = Math.floor((body.x1+radius)/2);
        const z0 = Math.floor((body.z0-radius)/2), z1 = Math.floor((body.z1+radius)/2);
        if ((x1-x0+1)*(z1-z0+1) > 256) {
            large.push(body);
            continue;
        }
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
            const id = key(x,z);
            if (!cells.has(id)) cells.set(id, []);
            cells.get(id).push(body);
        }
    }
    const nearby = (x,z) => cells.get(key(Math.floor(x/2),Math.floor(z/2))) || [];
    const clear = (x,z) => !large.some(body => penetration(body,x,z,radius))
        && !nearby(x,z).some(body => penetration(body,x,z,radius));
    function move(x, z, dx, dz) {
        // Keep each step shorter than the radius so even thin walls stop a
        // fast scroll or a dropped frame. Remove only the inward displacement.
        const steps = Math.max(1, Math.ceil(Math.hypot(dx,dz) / (radius * 0.35)));
        for (let i = 0; i < steps; i++) {
            let a = x + dx/steps, b = z + dz/steps;
            for (let pass = 0; pass < 5; pass++) {
                let changed = false;
                const local = nearby(a,b);
                for (const body of large.length ? local.concat(large) : local) {
                    const push = penetration(body, a, b, radius);
                    if (!push) continue;
                    a += push[0];
                    b += push[1];
                    changed = true;
                }
                if (!changed) break;
            }
            if (!clear(a,b) || Math.hypot(a-x,b-z) > radius * 0.7) break;
            x = a;
            z = b;
        }
        return [x,z];
    }
    return { bodies, radius, clear, move };
}

// Read rendered vertices in scene space, independent of Beat placement, rotation
// and scale. The scene can be attached to a transformed stage during loading.
function geometryPoints(mesh, inverse) {
    const matrix = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const position = mesh.geometry.attributes.position;
    const point = new Vector3();
    const points = [];
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(matrix);
        minY = Math.min(minY, point.y);
        maxY = Math.max(maxY, point.y);
        points.push([point.x, point.z]);
    }
    return { points, minY, maxY };
}

// Clip before projection: the top of a sloping wall may be metres away from
// its base. Projecting the complete mesh would block courtyards and doorways.
function clipHeight(points, height, above) {
    const clipped = [];
    let a = points.at(-1);
    for (const b of points) {
        const keep = (b.y >= height) === above;
        if (((a.y >= height) === above) !== keep) {
            clipped.push(a.clone().lerp(b, (height-a.y)/(b.y-a.y)));
        }
        if (keep) clipped.push(b);
        a = b;
    }
    return clipped;
}

// The preview only needs one outline for a small piece of furniture. Never
// hull a whole building, arch, tent or gate: its openings must stay walkable.
const smallProp = /chair|bench|desk|fence|box|cardboard|pallet|locker|shelf|speaker|bag|curtain|pushcar|workbench|lamp|cushion|plant|truss/i;
const decoration = /flower|lavender|balloo|leaves|foliage|petal|_plant\d*(?:_LOD|$)/i;

// Keep local details within a two-cell square (diagonal <= player diameter).
// Long thin rails can also share a hull when both ends fall in the same
// cells. Never bridge gaps between adjacent rails or merge broad faces.
function detailGroup(polygon) {
    const cell = WALK_RADIUS / Math.SQRT2;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of polygon) {
        x0 = Math.min(x0,p.x);
        z0 = Math.min(z0,p.z);
        x1 = Math.max(x1,p.x);
        z1 = Math.max(z1,p.z);
    }
    const x = Math.floor(x0 / cell), z = Math.floor(z0 / cell);
    const w = Math.max(1,Math.floor(x1 / cell) - x);
    const d = Math.max(1,Math.floor(z1 / cell) - z);
    if (w > 1 && d > 1) return null;
    if (w === 1 && d === 1) return x + ',' + z;
    return x + ',' + z + ',' + w + ',' + d;
}

// Keep only the outline's extreme points on each axis and diagonal. A
// perforated fence can supply thousands of repeated vertices per metre.
function extendOutline(points, {x,z}) {
    if (!points.length) {
        for (let i = 0; i < 8; i++) points.push([x,z]);
        return;
    }
    if (x < points[0][0]) { points[0][0] = x; points[0][1] = z; }
    if (x > points[1][0]) { points[1][0] = x; points[1][1] = z; }
    if (z < points[2][1]) { points[2][0] = x; points[2][1] = z; }
    if (z > points[3][1]) { points[3][0] = x; points[3][1] = z; }
    if (x+z < points[4][0]+points[4][1]) { points[4][0] = x; points[4][1] = z; }
    if (x+z > points[5][0]+points[5][1]) { points[5][0] = x; points[5][1] = z; }
    if (x-z < points[6][0]-points[6][1]) { points[6][0] = x; points[6][1] = z; }
    if (x-z > points[7][0]-points[7][1]) { points[7][0] = x; points[7][1] = z; }
}

function addSurfaceColliders(root, inverse, bodies, floor, compact) {
    const low = floor + 0.16, high = floor + 1.72;
    const matrix = new Matrix4(), bounds = new Box3();
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    const ab = new Vector3(), ac = new Vector3();
    root.traverseVisible(mesh => {
        if (!mesh.isMesh || mesh.isSkinnedMesh || /shielding|farbg|_vgt|grass|flower[s_]|cloud|decal|_water|_river$|_LOD[1-9]/i.test(mesh.name)) return;
        if (compact && decoration.test(mesh.name)) return;
        matrix.multiplyMatrices(inverse, mesh.matrixWorld);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        bounds.copy(mesh.geometry.boundingBox).applyMatrix4(matrix);
        if (bounds.max.y < low || bounds.min.y >= high) return;
        const { index, attributes: { position } } = mesh.geometry;
        const single = compact && smallProp.test(mesh.name) &&
            Math.max(bounds.max.x-bounds.min.x, bounds.max.z-bounds.min.z) <= 2.5;
        const groups = compact ? new Map() : null;
        const vertex = (point, i) => point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrix);
        for (let i = 0; i+2 < (index?.count ?? position.count); i += 3) {
            vertex(a,i);
            vertex(b,i+1);
            vertex(c,i+2);
            const minY = Math.min(a.y,b.y,c.y), maxY = Math.max(a.y,b.y,c.y);
            if (maxY < low || minY >= high) continue;
            const normal = ab.subVectors(b,a).cross(ac.subVectors(c,a));
            if (!normal.lengthSq() || Math.abs(normal.y) >= normal.length() * 0.7) continue;
            let polygon = [a,b,c];
            if (minY < low) polygon = clipHeight(polygon,low,true);
            if (maxY >= high) polygon = clipHeight(polygon,high,false);
            if (polygon.length < 2) continue;
            if (compact) {
                const key = single ? 0 : detailGroup(polygon);
                if (key !== null) {
                    let points = groups.get(key);
                    if (!points) {
                        points = [];
                        groups.set(key,points);
                    }
                    for (const p of polygon) extendOutline(points,p);
                    continue;
                }
            }
            bodies.push(footprint(polygon.map(p => [p.x,p.z]), mesh.name, 'model'));
        }
        if (groups) for (const points of groups.values()) bodies.push(footprint(points, mesh.name, 'model'));
    });
}

export function buildWalkSpace(root, id, shapes, repaired = true, floor = 0, compact = false) {
    const classroom = /^env_3d_(adv|home|prod)_classroom-/.test(id);
    const hallway = /^env_3d_adv_hallway-/.test(id);
    const bodies = [];
    for (const shape of shapes) {
        // The classroom purifier's authored box sits over the exercise ball.
        // Use the purifier mesh below, retaining the raw box in the export.
        if (classroom && shape.path.includes('_aircleaner0 ')) continue;
        const body = projectCollider(shape, floor);
        if (body) bodies.push(body);
    }
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert();
    if (!classroom && !hallway) {
        addSurfaceColliders(root, inverse, bodies, floor, compact);
        return createWalkSpace(bodies);
    }
    function wall(a,b) {
        bodies.push(footprint([a,b], 'wall', 'boundary'));
    }
    if (classroom) {
        // Room-side surfaces of the walls, including the closed sliding doors.
        const corners = [[-3.88,-5.04],[1.85,-5.04],[1.85,4.32],[-3.88,4.32]];
        corners.forEach((p,i) => wall(p, corners[(i+1)%4]));
    }
    root.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const name = mesh.name;
        const roomWall = hallway && name.startsWith('Geo_roomwall_');
        if (!roomWall && !/^Geo_(door|blackboard|body|desk\d|chair|shelf|balanceball|cardboard|box|locker|tv\d|mirror|plant\d+_std|aircleaner|pushcar|fence|rollseats|fireextinguisher|codereel|dustbin|sidedesk|refrigerator|umbrellastand|whiteboard|hangerrack|bag\d)/.test(name)) return;
        const { points, minY, maxY } = geometryPoints(mesh, inverse);
        if (minY > 1.65 || maxY < 0.2) return;
        if (roomWall) {
            // The curved hallway walls are several connected quads. Project
            // the individual faces, never the convex hull of the whole bend.
            const index = mesh.geometry.index;
            for (let i = 0; i < (index?.count ?? points.length); i += 3) {
                const face = [0,1,2].map(j => points[index ? index.getX(i+j) : i+j]);
                bodies.push(footprint(face, name, 'boundary'));
            }
            return;
        }
        const body = footprint(points, name, 'model');
        if (classroom && (body.x1 < -3.9 || body.x0 > 1.86 || body.z1 < -5.06 || body.z0 > 4.34)) return;
        bodies.push(body);
    });
    if (hallway && !repaired) {
        // Stop at the last complete floor tiles even with the end walls hidden.
        for (const sign of [-1,1]) wall([sign*35.312,-19.203], [sign*37.993,-16.522]);
    }
    return createWalkSpace(bodies);
}

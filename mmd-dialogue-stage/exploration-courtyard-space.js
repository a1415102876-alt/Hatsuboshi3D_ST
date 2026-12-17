import { Box3, Matrix4, Vector3 } from './vendor/three/build/three.module.js';
import { createWalkSpace, projectCollider } from './scene-collision.js';

// Geo_ground_05..08 have 17 outer edges per quadrant at 19.24–19.27 m.
// The surrounding stairs, planters, trees and buildings are on higher levels.
const rim = 19.24;

function addHull(bodies, path, vertices, source = 'model') {
    const body = projectCollider({type:'mesh', path, vertices});
    if (body) bodies.push({...body, source});
}

function addRim(bodies) {
    const sides = 68;
    const point = (i,r) => [r*Math.cos(i*2*Math.PI/sides), 0.5, r*Math.sin(i*2*Math.PI/sides)];
    for (let i=0; i<sides; i++) {
        // Fill the corners of the navigation grid too. The same bodies are
        // re-indexed at a slightly larger radius for the walking idols.
        addHull(bodies, 'courtyard rim',
            [point(i,rim), point(i+1,rim), point(i+1,28), point(i,28)], 'boundary');
    }
}

function addPond(bodies, points) {
    // Geo_uv1 combines the peripheral walls and the crescent-shaped pool.
    // Overlapping angular slices close both lips of the pool while leaving
    // the service lane between its inner edge and the stage walkable.
    const slices = new Map();
    for (const p of points) {
        if (p[0]*p[0]+p[2]*p[2] > 12*12) continue;
        const sector = Math.floor(Math.atan2(p[0],-p[2])*5);
        for (const key of [sector,sector+1]) {
            if (!slices.has(key)) slices.set(key, []);
            slices.get(key).push(p);
        }
    }
    for (const slice of slices.values()) addHull(bodies, 'Geo_uv1', slice);
}

export function buildCourtyardSpace(root, shapes = []) {
    const bodies = shapes.map(shape => projectCollider(shape)).filter(Boolean);
    const benches = bodies.some(body => /bench/i.test(body.label));
    addRim(bodies);
    root.updateWorldMatrix(true,true);
    const inverse = root.matrixWorld.clone().invert();
    const matrix = new Matrix4(), point = new Vector3(), bounds = new Box3(), stage = new Box3();
    root.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const { name, geometry } = mesh;
        if (!/^Geo_(uv1$|street1|base0|curtain|stairs0|pushcar|box\d|mixer|speaker0|bench)/.test(name)) return;
        if (benches && name.startsWith('Geo_bench')) return;
        matrix.multiplyMatrices(inverse, mesh.matrixWorld);
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        bounds.copy(geometry.boundingBox).applyMatrix4(matrix);
        if (bounds.min.y > 1.72 || bounds.max.y < 0.08) return;
        // The 36 one-metre risers form one solid deck. The two taller
        // Geo_base0 meshes are free-standing speaker tripods on its sides.
        if (/^Geo_(base0|curtain)/.test(name) && bounds.max.y < 0.6) {
            stage.union(bounds);
            return;
        }
        const { position } = geometry.attributes;
        const points = [];
        for (let i=0; i<position.count; i++) {
            point.fromBufferAttribute(position,i).applyMatrix4(matrix);
            points.push(point.toArray());
        }
        if (name === 'Geo_uv1') addPond(bodies, points);
        else addHull(bodies, name, points);
    });
    if (!stage.isEmpty()) {
        const { min:a, max:b } = stage;
        addHull(bodies, 'Geo_base0', [[a.x,b.y,a.z],[a.x,b.y,b.z],[b.x,b.y,b.z],[b.x,b.y,a.z]]);
    }
    const walk = createWalkSpace(bodies);
    return {...walk, clear:(x,z) => x*x+z*z < rim*rim && walk.clear(x,z)};
}

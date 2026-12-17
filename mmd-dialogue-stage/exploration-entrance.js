import { Box3, Matrix4, Vector3 } from './vendor/three/build/three.module.js';
import { createWalkSpace, projectCollider } from './scene-collision.js';

// The exterior gate is in the "to school" sets, including the opening.
// The similarly named school-entrance-00/01 images show the interior lobby.
export const isEntranceScene = id => /^(?:env_3d_adv_|adv-)toschool(?:op)?-00-0[012]-(?:noon|evening|night)$/.test(id);

// Geo_nearground_1, _2 and _7 form the near sidewalk. Follow the actual
// edge of Geo_nearground_6 around the planting beds to the foot of the
// steps. The road, upper landings and distant scenery are outside this level.
const paving = [
    [-20.70,5.78], [29.04,5.78], [29.04,-.98], [7.03,-.98],
    [7.03,-17.48], [6.54,-17.48], [6.19,-17.65], [5.97,-17.84],
    [5.76,-18.20], [5.62,-18.72], [5.62,-28.31], [5.76,-28.66],
    [6.03,-28.97], [6.40,-29.26], [6.96,-29.51], [11.08,-30.73],
    [12.05,-31.09], [12.63,-31.58], [12.63,-34.06], [22.18,-34.06],
    [22.18,-41.70], [19.40,-41.30], [13.98,-39.94],
    [8.55,-38.04], [-.89,-34.24], [-3.72,-32.76], [-3.72,-.77], [-20.70,-.77],
];

function onPaving(x,z,paving) {
    let inside = false;
    for (let i=0, j=paving.length-1; i<paving.length; j=i++) {
        const [a,b] = paving[j], [c,d] = paving[i];
        if ((b>z) !== (d>z) && x < a+(z-b)*(c-a)/(d-b)) inside = !inside;
    }
    return inside;
}

function addFootprint(bodies, path, points, source = 'model') {
    const vertices = points.map(([x,z]) => [x,.5,z]);
    const body = projectCollider({type:'mesh', path, vertices});
    if (body) bodies.push({...body,source});
}

function addProps(root, bodies, left, right) {
    root.updateWorldMatrix(true,true);
    const inverse = root.matrixWorld.clone().invert();
    const matrix = new Matrix4(), bounds = new Box3(), point = new Vector3();
    const benches = bodies.some(body => /bench/i.test(body.label));
    root.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const {name, geometry} = mesh;
        // The seasonal layout adds stalls, crowd barriers and decorations.
        // Never project the OP auditorium, which sits 36 m below the street.
        if (!/^Geo_(?:street0|low|bench|wood0_std|O_wood0_vgt|wood2_(?:stg|vgt)|nobori|fence0|truss|balloon|panel|weight|tent|signboad|pushcar|cardboard|box|desk|chair|base0|christmastree)/.test(name)) return;
        if (benches && name.startsWith('Geo_bench')) return;
        matrix.multiplyMatrices(inverse, mesh.matrixWorld);
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        bounds.copy(geometry.boundingBox).applyMatrix4(matrix);
        const {min,max} = bounds;
        if (max.y < .08 || min.y > 1.72 || max.z < -41.74 || min.z > 5.78 ||
            max.x < left || min.x > right || (max.z < -.98 && max.x < -3.72) ||
            (max.z < -.98 && min.z > -28.31 && min.x > 7.03)) return;
        const points = [];
        const {position} = geometry.attributes;
        for (let i=0; i<position.count; i++) {
            point.fromBufferAttribute(position,i).applyMatrix4(matrix);
            if (point.y <= 1.72) points.push([point.x,point.z]);
        }
        addFootprint(bodies,name,points);
    });
}

export function buildEntranceSpace(root, id, shapes = [], frontage) {
    if (!isEntranceScene(id)) return null;
    const bodies = shapes.map(shape => projectCollider(shape)).filter(Boolean);
    const edge = frontage ? paving.map(([x,z])=>[x===-20.70 ? frontage[0] : x===29.04 ? frontage[1] : x,z]) : paving;
    edge.forEach((p,i) => addFootprint(bodies,'paving',[p,edge[(i+1)%edge.length]],'boundary'));
    // The two open leaves share Geo_gate1. A single hull across this mesh
    // would seal the entrance. The arch above them starts at y=3.05 m.
    function box(name,x0,x1,z0,z1) {
        addFootprint(bodies,name,[[x0,z0],[x1,z0],[x1,z1],[x0,z1]]);
    }
    box('Geo_gate1',-2.94,-2.83,-3.93,.03);
    box('Geo_gate1',4.73,4.84,-3.93,.03);
    box('Geo_wall1',-3.68,-2.84,-1.02,.42);
    box('Geo_wall1',4.75,5.58,-1.02,.42);
    box('Geo_wall2',-4.60,-3.49,-1.41,-.39);
    box('Geo_wall2',5.37,6.48,-1.41,-.39);
    box('Geo_wall3',5.58,7.03,-1.25,-.99);
    addProps(root,bodies,edge[0][0],edge[1][0]);
    const walk = createWalkSpace(bodies);
    return {
        ...walk,
        clear: (x,z) => onPaving(x,z,edge) && walk.clear(x,z),
        floor: 0,
        // Perspective preview convention: yaw=0 looks along -Z.
        spawn: {x:.95, y:1.55, z:5.35, yaw:0, pitch:.23},
    };
}

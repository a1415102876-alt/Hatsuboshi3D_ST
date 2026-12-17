import { Group, Mesh } from './vendor/three/build/three.module.js';

// Geo_bridge0 in the courtyard after its (-90°) placement at (1, -1.83, -108).
// Positive local Z heads northwest from the courtyard towards the hall.
const cx = -59.34443932, cz = -159.99730265;
const yaw = .82905397307;
const sin = Math.sin(yaw), cos = Math.cos(yaw);
const half = 32.547531, shoulder = 22.780993;
const near = -33.85, far = half + 5.12;
const world = (z,y) => ({x:cx-sin*z, y, z:cz-cos*z});

export const hallPlacement = { ...world(half+20,7), yaw };

// The original deck is flat at both ends and rises 2.66 m at the crown.
// Retain a low crown on a rising deck, with level landings at y=3 and 7.
const crown = z => Math.max(0, 1-Math.abs(z)/shoulder);
const height = z => z <= -shoulder ? 3 : z >= shoulder ? 7 : 5 + 2*z/shoulder + .66*crown(z);

function landing(z) {
    if (z < -shoulder) return -shoulder + (z+shoulder)*(-near-shoulder)/(half-shoulder);
    if (z > shoulder) return shoulder + (z-shoulder)*(far-shoulder)/(half-shoulder);
    return z;
}

function fitBridge(source) {
    // Preserve the original UVs and rail details. Only the clone changes.
    const geometry = source.geometry.clone();
    const { position } = geometry.attributes;
    for (let i=0; i<position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        const deck = -5.976099 + 2.661102*crown(z);
        // In the distant model the longitudinal arch lands across the
        // middle of each path. Shift its feet towards opposite parapets,
        // keeping the transverse arch and the paving in their original X.
        const span = Math.abs(z);
        const arch = Math.abs(x)<1.75 && (y>deck+.05 || (span>24 && span<28));
        const shift = arch ? Math.sign(z)*1.74*Math.max(0,Math.min(1,(span-2)/19)) : 0;
        position.setXYZ(i,x+shift,y-deck+height(z),landing(z));
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, source.material);
    mesh.name = 'CampusBridge';
    mesh.position.y = .002; // Avoid coplanar pavement at the two overlaps.
    return mesh;
}

function addPiers(root, stone) {
    if (!stone) return;
    // Use the same masonry and UVs as the rim. The upper blocks tuck into
    // the 93 cm thick deck, the posts run down past the lower courtyard.
    function block(x,y,z,w,h,d) {
        const mesh = new Mesh(stone.geometry,stone.material);
        mesh.name = 'CampusBridgePier';
        mesh.position.set(x,y,z);
        mesh.scale.set(w/2,h/1.3,d/2);
        root.add(mesh);
    }
    const footing = -5.1; // just below the riverbed
    for (const z of [-26,-13,0,13,26,35]) {
        const y = height(z)-1.34;
        block(0,y,z,6.4,.68,2.2);
        for (const x of [-2.22,2.22]) block(x,footing,z,1.48,y-footing+.1,1.62);
    }
}

// Match the rooftop sampler. Undefined delegates to the rest of the map,
// null is a solid object, and a number is the walkable elevation.
function sample(x,z) {
    const dx = x-cx, dz = z-cz;
    const along = -dx*sin - dz*cos;
    const across = -dx*cos + dz*sin;
    if (along<near || along>far || Math.abs(across)>3.55) return undefined;
    if (Math.abs(across)>2.84) return null;
    // Clearance for both the arch feet and the suspension cables above
    // them. Their positions follow the same extended landings as the mesh.
    if (across*Math.sign(along) > .98 && Math.abs(along) > shoulder &&
        Math.abs(along) < Math.abs(landing(Math.sign(along)*27.7))) return null;
    return height(along);
}

export function buildCampusBridge(courtyardRoot) {
    const source = courtyardRoot.getObjectByName('Geo_bridge0');
    if (!source?.isMesh) throw new Error('中庭模型中未找到连桥 Geo_bridge0');
    const root = new Group();
    root.name = 'CourtyardToHall';
    root.position.set(cx,0,cz);
    root.rotation.y = yaw-Math.PI;
    const deck = fitBridge(source);
    root.add(deck);
    addPiers(root,courtyardRoot.getObjectByName('Geo_stonewall0'));
    return {
        root, sample, start:world(near+.04,3), end:world(far-.04,7),
        dispose() { deck.geometry.dispose(); },
    };
}

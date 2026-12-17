import { Box3, BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from './vendor/three/build/three.module.js';
import { buildWalkSpace } from './scene-collision.js';
import { indexGround } from './exploration-scene-space.js';

export const campusRoofPose = { x:77.3, y:12.8, z:-73, yaw:0 };
const street = 3, deck = campusRoofPose.y, sill = deck + .22;
const stairX = 63.4, gateZ = -57.4;
const flights = 4, steps = 14, tread = .31, rest = .94;
const run = steps*tread, rise = (sill-street)/flights;
const start = gateZ - 1.1 - flights*run - (flights-1)*rest;

// Derive the gate and scenery in the unplaced model's local coordinates.
// Unity exports the fence and its trim as two meshes at the same station.
function prepareRoof(root) {
    root.updateWorldMatrix(true,true);
    const inverse = root.matrixWorld.clone().invert();
    const matrix = new Matrix4(), bounds = new Box3(), p = new Vector3();
    root.traverse(mesh => {
        if (!mesh.isMesh) return;
        const {geometry} = mesh;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        matrix.multiplyMatrices(inverse,mesh.matrixWorld);
        bounds.copy(geometry.boundingBox).applyMatrix4(matrix);
        bounds.getCenter(p);
        if (p.x < -14 || p.x > 18 || p.z < -26 || p.z > 29 || bounds.max.y < -1 ||
            bounds.max.x-bounds.min.x > 60 || bounds.max.z-bounds.min.z > 60 ||
            (Math.abs(p.x+11.54)<.12 && Math.abs(p.z-15.6)<.15 && /^Geo_(fence0|stdco)/i.test(mesh.name))) {
            mesh.visible = false;
        }
    });
}

// Copy the corridor, glass, masonry and lamps together. Its courtyard-facing
// windows become the west facade. The original east wing and bridge stay put.
function addWing(group,garden) {
    const wing = new Group();
    wing.name = 'campus-west-wing';
    wing.position.set(71.65,street,-68.85);
    wing.rotation.y = Math.PI;
    wing.scale.z = 1.48;
    const origin = new Group();
    origin.position.set(13.93,0,-43.84);
    wing.add(origin);
    garden.updateWorldMatrix(true,true);
    const inverse = garden.matrixWorld.clone().invert();
    garden.traverse(mesh => {
        if (!mesh.isMesh || !/^Geo_(schoolwall_[34]|schoolfloor1|light[345]|glass4|corridor[456])$/.test(mesh.name)) return;
        const copy = mesh.clone(false);
        copy.matrixAutoUpdate = false;
        copy.matrix.multiplyMatrices(inverse,mesh.matrixWorld);
        origin.add(copy);
    });
    group.add(wing);
}

// Bake the new structural pieces into one static mesh. The scene's baked
// lightmaps have no UVs for them, so shade the faces with vertex colours.
function structure(group) {
    const cube = new BoxGeometry(), positions = [], colors = [], indices = [];
    const {position, normal} = cube.attributes;
    const p = new Vector3(), n = new Vector3(), colour = new Color();
    function beam(x,y,z,w,h,d,tint,angle=0) {
        const base = positions.length/3, cos = Math.cos(angle), sin = Math.sin(angle);
        colour.set(tint);
        for (let i=0; i<position.count; i++) {
            p.fromBufferAttribute(position,i);
            n.fromBufferAttribute(normal,i);
            positions.push(x+p.x*w, y+p.y*h*cos-p.z*d*sin, z+p.z*d*cos+p.y*h*sin);
            const light = .74 + .22*(n.y*cos-n.z*sin) + .07*n.x + .1*(n.z*cos+n.y*sin);
            colors.push(colour.r*light,colour.g*light,colour.b*light);
        }
        for (const index of cube.index.array) indices.push(base+index);
    }
    const stone = 0xebe3d6, trim = 0xfff9ec, steel = 0x567382, glass = 0x84b0c7;
    // Slab, shadow line and spine between the two wings. The north end
    // overhangs the pedestrian approach without closing it off at street level.
    beam(79.05,12.08,-71.45,27.88,.38,50.9,stone);
    beam(79.05,12.28,-71.45,27.95,.08,51,trim);
    beam(79.05,12.43,-71.45,27.55,.24,50.6,0xa2b1a8);
    beam(78.8,7.5,-68.85,3.1,9,43.28,stone);
    // The south end extends beyond the raised lawn onto the lower forecourt.
    beam(72.92,1.3,-51.4,14.84,3.4,9.5,0xb7bcb8);
    beam(72.92,2.89,-51.4,14.94,.23,9.6,trim);
    beam(72.92,.12,-51.4,14.94,.44,9.6,0x9fa9a7);
    function windows(x,z,count,level) {
        const y = street + 1.56 + level*2.95;
        beam(x,y,z,count*2.95,2.98,.23,stone);
        beam(x,y+1.39,z,count*2.95,.18,.52,trim);
        for (let i=0; i<count; i++) {
            const cx = x + (i-(count-1)*.5)*2.95;
            beam(cx,y,z,2.38,1.92,.26,steel);
            beam(cx,y,z,2.25,1.79,.28,glass);
            beam(cx,y,z,.07,1.8,.32,trim);
            beam(cx,y+.49,z,2.29,.07,.32,trim);
            beam(cx,y-1,z,2.52,.1,.46,trim);
        }
    }
    for (let level=0; level<3; level++) {
        windows(72.92,-90.88,5,level);
        windows(72.92,-46.82,5,level);
    }
    // The eastern end extends above the existing footpath as a canopy.
    for (let i=0; i<6; i++) beam(81+i*2.1,11.73,-51.4,.22,.36,10.2,trim);
    for (let i=0; i<10; i++) beam(66+i*2.9,11.75,-93.5,.22,.36,6.6,trim);

    const width = 2.6;
    const approach = start+98;
    beam(stairX,2.946,start-approach/2,3.68,.07,approach,0xb7bec0);
    for (let i=0;i<14;i++) {
        beam(stairX,2.98,start-(i+.5)*approach/14,3.36,.02,approach/14-.025,stone);
    }
    function rail(x,y,z,length,dy) {
        const posts = Math.ceil(length/.78);
        for (let j=0; j<=posts; j++) {
            beam(x,y+.49+dy*j/posts,z+length*j/posts,.063,1.12,.063,steel);
        }
        for (const h of [.28,.65,1.04]) {
            beam(x,y+h+dy/2,z+length/2,.086,.075,Math.hypot(length,dy),steel,-Math.atan2(dy,length));
        }
    }
    for (let f=0; f<flights; f++) {
        const z = start+f*(run+rest), y = street+f*rise;
        for (let i=0; i<steps; i++) {
            const top = y+rise*(i+1)/steps;
            beam(stairX,top-.13,z+(i+.5)*tread,width,.26,tread,stone);
            beam(stairX,top-.025,z+(i+.035)*tread,width,.05,.045,trim);
        }
        for (const x of [stairX-width/2,stairX+width/2]) {
            rail(x,y,z,run,rise);
            beam(x,y+rise/2-.16,z+run/2,.15,.34,Math.hypot(run,rise),steel,-Math.atan2(rise,run));
            if (f<flights-1) rail(x,y+rise,z+run,rest,0);
            beam(x,street+(f+1)*rise/2,z+run+.16,.21,(f+1)*rise,.21,steel);
        }
        if (f<flights-1) beam(stairX,y+rise-.16,z+run+rest/2,width,.32,rest,stone);
    }
    // Bridge over the original parapet. Three short treads meet the lawn
    // between the two benches, 20 cm below the central wooden deck.
    beam(63.82,sill-.16,gateZ,3.44,.32,2.2,stone);
    rail(62.1,sill,gateZ-1.1,2.2,0);
    for (const h of [.3,.65,1.04]) {
        beam(63.79,sill+h,gateZ+1.1,3.44,.075,.08,steel);
        beam(65.1,sill+h,gateZ-1.1,.84,.075,.08,steel);
    }
    for (const x of [62.94,63.78,64.62,65.46]) beam(x,sill+.5,gateZ+1.1,.065,1.1,.065,steel);
    for (let i=0; i<3; i++) beam(65.69+i*.3,sill-.14*(i+1)-.08,gateZ,.3,.16,1.62,stone);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
    geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);
    cube.dispose();
    const mesh = new Mesh(geometry,new MeshBasicMaterial({vertexColors:true}));
    mesh.name = 'campus-roof-stairs';
    group.add(mesh);
}

export function buildCampusRoof(rooftop,garden,shapes=[]) {
    prepareRoof(rooftop);
    const walk = buildWalkSpace(rooftop,'env_3d_adv_rooftop-00-00-noon',shapes,true,0,true);
    const ground = indexGround(rooftop,0);
    const group = new Group();
    group.name = 'campus-roof-extension';
    group.position.set(-campusRoofPose.x,-deck,-campusRoofPose.z);
    addWing(group,garden);
    structure(group);
    rooftop.add(group);

    function sample(x,z,previousHeight) {
        const step = y => previousHeight == null || Math.abs(previousHeight-y) < .32 ? y : null;
        const dx = Math.abs(x-stairX), dz = Math.abs(z-gateZ);
        if (x>=64.4 && x<=66.44 && dz<.64) {
            return step(sill-.42*Math.min(1,Math.max(0,(x-65.54)/.9)));
        }
        if (z>=start && z<=gateZ+1.36 && dx<1.56) {
            if (dx>1.02 || z>gateZ+.84) return null;
            const t = z-start;
            const f = Math.min(flights-1,Math.floor(t/(run+rest)));
            const ramp = (t-f*(run+rest)+tread/2)/run;
            return step(street+rise*(f+Math.min(1,ramp)));
        }
        const localX = x-campusRoofPose.x, localZ = z-campusRoofPose.z;
        if (localX < -13 || localX > 16 || localZ < -25 || localZ > 28) return undefined;
        if (previousHeight == null || previousHeight > deck-1) {
            const h = ground(localX,localZ,0,.25);
            if (h != null && walk.clear(localX,localZ)) return step(deck+h);
            if (previousHeight != null) return null;
        }
        if (x>=65.25 && x<=80.55 && z>=-91.3 && z<=-46.4) return null;
        // Delegate the existing east wing and streets to the campus sampler.
        return undefined;
    }
    return {sample,spawn:{x:69.4,y:deck,z:gateZ,yaw:Math.PI/2,pitch:-.12}};
}

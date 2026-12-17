import assert from 'node:assert/strict';
import test from 'node:test';
import {
    BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, Raycaster, Vector3,
} from '../vendor/three/build/three.module.js';
import { buildCampusBridge, hallPlacement } from '../exploration-campus-bridge.js';

// A small copy of the deck's measured longitudinal profile. No assets
// or WebGL context are needed to check the world-space floor and seams.
function courtyard() {
    const scene = new Group();
    scene.position.set(1,-1.83,-108);
    scene.rotation.y = -Math.PI/2;
    const geometry = new BufferGeometry();
    const positions = [], indices = [];
    for (const z of [-32.547531,-22.780993,0,22.780993,32.547531]) {
        const y = z ? -5.976099 : -3.314997;
        const i = positions.length/3;
        positions.push(-3.24,y,z,3.24,y,z);
        if (i) indices.push(i-2,i,i-1, i-1,i,i+1);
    }
    geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
    geometry.setIndex(indices);
    const bridge = new Mesh(geometry);
    bridge.name = 'Geo_bridge0';
    bridge.visible = false;
    bridge.position.set(-51.9973,11.162,60.34444);
    const stone = new Mesh(new BoxGeometry(2,1.3,2));
    stone.name = 'Geo_stonewall0';
    scene.add(bridge,stone);
    scene.updateMatrixWorld();
    return scene;
}

test('the bridge opens on the courtyard paving and meets the centre of the hall path', () => {
    const {start,end,sample} = buildCampusBridge(courtyard());
    assert.ok(Math.hypot(start.x-1,start.z+108) < 46.58);
    assert.equal(sample(start.x,start.z),3);
    const dx = end.x-hallPlacement.x, dz = end.z-hallPlacement.z;
    const c = Math.cos(hallPlacement.yaw), s = Math.sin(hallPlacement.yaw);
    assert.ok(Math.abs(c*dx-s*dz) < .001);
    assert.ok(s*dx+c*dz > 14.8 && s*dx+c*dz < 15);
    assert.equal(sample(end.x,end.z),hallPlacement.y);
    assert.equal(sample(1,-108),undefined);
    assert.equal(sample(hallPlacement.x,hallPlacement.z),undefined);
});

test('the collision height follows the actual mesh continuously, even when the source bridge is hidden', () => {
    const scene = courtyard();
    const source = scene.getObjectByName('Geo_bridge0');
    const original = source.geometry.attributes.position.array.slice();
    const {root,start,end,sample} = buildCampusBridge(scene);
    const bridge = root.getObjectByName('CampusBridge');
    assert.ok(bridge.visible && !source.visible);
    assert.notEqual(bridge.geometry,source.geometry);
    assert.equal(bridge.material,source.material);
    assert.deepEqual(source.geometry.attributes.position.array,original);
    assert.ok(root.getObjectByName('CampusBridgePier'));
    root.updateMatrixWorld();
    const ray = new Raycaster();
    let previous = start.y;
    for (let i=0; i<=720; i++) {
        const x = start.x+(end.x-start.x)*i/720, z = start.z+(end.z-start.z)*i/720;
        const y = sample(x,z);
        assert.ok(y !== null && y>=previous && y-previous<.013);
        ray.set(new Vector3(x,y+1.55,z),new Vector3(0,-1,0));
        const [hit] = ray.intersectObject(bridge);
        assert.ok(hit && Math.abs(hit.point.y-y)<.003);
        previous = y;
    }
});

test('rail clearance and arch footings leave a continuous lane through the centre', () => {
    const {root,sample} = buildCampusBridge(courtyard());
    const at = (x,z) => {
        const p = root.localToWorld(new Vector3(x,0,z));
        return sample(p.x,p.z);
    };
    for (const sign of [-1,1]) {
        assert.equal(at(sign*3,0),null);
        assert.ok(Number.isFinite(at(sign*2.8,0)));
        assert.equal(at(sign*1.5,sign*26),null);
        assert.ok(Number.isFinite(at(-sign*1.5,sign*26)));
        for (let i=-33; i<=37; i++) assert.ok(Number.isFinite(at(sign*.95,i)));
    }
});

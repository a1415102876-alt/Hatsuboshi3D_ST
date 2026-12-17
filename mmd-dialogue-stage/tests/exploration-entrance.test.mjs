import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from '../vendor/three/build/three.module.js';
import { isEntranceScene, buildEntranceSpace } from '../exploration-entrance.js';

const scenes = JSON.parse(readFileSync(new URL('../scene-colliders.json', import.meta.url))).scenes;
const noon = 'env_3d_adv_toschool-00-00-noon';

test('entry preview looks through the gate and frames the whole arch from the sidewalk', () => {
    assert.ok(isEntranceScene('adv-toschool-00-00-noon'));
    assert.ok(!isEntranceScene('env_2d_adv_school-entrance-00-noon'));
    assert.ok(!isEntranceScene('env_3d_adv_schoolgarden-00-00-noon'));
    const walk = buildEntranceSpace(new Group(),noon,scenes[noon]);
    const {x,y,z,yaw,pitch} = walk.spawn;
    assert.ok(walk.clear(x,z));
    assert.equal(walk.floor,0);
    const camera = new PerspectiveCamera(64,16/9,.025,450);
    camera.position.set(x,y,z);
    camera.lookAt(x+Math.sin(yaw),y+Math.tan(pitch),z-Math.cos(yaw));
    camera.updateMatrixWorld();
    for (const edge of [-3.66,5.56]) {
        for (const height of [0,5.75]) {
            const p = new Vector3(edge,height,height ? .61 : 0).project(camera);
            assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1);
        }
    }
});

test('all entrance layouts permit the main walk to the benches and the paved turn below the stairs', () => {
    for (const id of [noon,'env_3d_adv_toschool-00-00-evening','env_3d_adv_toschool-00-02-noon','env_3d_adv_toschoolop-00-00-noon']) {
        const walk = buildEntranceSpace(new Group(),id,scenes[id]);
        let {x,z} = walk.spawn;
        for (const [u,v] of [[.95,-22.5],[4,-22.5],[.95,-22.5],[.95,-31],[4,-33],[10,-35.5],[17,-38.25],[21,-38.25]]) {
            [x,z] = walk.move(x,z,u-x,v-z);
            assert.ok(Math.hypot(x-u,z-v) < .001,id);
        }
        assert.ok(!walk.clear(4.88,-22.49));
        assert.ok(!walk.clear(4.88,-24.49));
        assert.ok(!walk.clear(25,-38));
        assert.ok(!walk.clear(0,-40));
        assert.ok(!walk.clear(0,8));
        assert.ok(!walk.clear(8,-22));
    }
});

test('open gate leaves and pillars remain solid from either side, without blocking the middle', () => {
    const walk = buildEntranceSpace(new Group(),noon,scenes[noon]);
    assert.ok(walk.clear(.95,-1));
    assert.ok(walk.move(.95,-2,20,0)[0] < 4.5);
    assert.ok(walk.move(.95,-2,-20,0)[0] > -2.6);
    assert.ok(walk.move(-3.2,3,0,-12)[1] > .6);
    assert.ok(walk.move(5.1,3,0,-12)[1] > .6);
    assert.ok(walk.move(.95,4,0,10)[1] < 5.78);
});

test('seasonal decorations and lamps use scene coordinates, excluding overhead and underground meshes', () => {
    const root = new Group();
    root.rotation.y = .75;
    root.position.set(-6,2,8);
    root.scale.setScalar(12.5);
    for (const [name,x,y,z] of [['Geo_street0_73',5,0,-8.5],['Geo_nobori0',10,0,0],
        ['Geo_panel0_1',4.5,0,-18],['Geo_balloon1',2,3,-9],['Geo_chair1',0,-36,-21]]) {
        const prop = new Mesh(new BoxGeometry(.4,1.1,.4));
        prop.name = name;
        prop.position.set(x,y+.55,z);
        root.add(prop);
    }
    const walk = buildEntranceSpace(root,noon,scenes[noon]);
    for (const p of [[5,-8.5],[10,0],[4.5,-18]]) assert.ok(!walk.clear(...p));
    assert.ok(walk.clear(2,-9));
    assert.ok(walk.clear(0,-21));
});

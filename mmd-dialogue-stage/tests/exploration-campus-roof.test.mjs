import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh } from '../vendor/three/build/three.module.js';
import { buildCampusRoof, campusRoofPose } from '../exploration-campus-roof.js';

function box(root,name,x,y,z,w,h,d) {
    const mesh = new Mesh(new BoxGeometry(w,h,d));
    mesh.name = name;
    mesh.position.set(x,y,z);
    root.add(mesh);
    return mesh;
}

function fixture() {
    const rooftop = new Group(), garden = new Group();
    rooftop.position.set(43,-1,7);
    rooftop.rotation.y = .42;
    garden.position.set(100,3,-115);
    const source = box(garden,'Geo_schoolwall_3',-12.9,4.5,43.8,9.5,9,29.6);
    const far = box(rooftop,'Geo_hallexterior',189,-10,194,275,.8,203);
    const horizon = box(rooftop,'Geo_farground',0,0,0,400,.3,300);
    const gate = box(rooftop,'Geo_fence0_16',-11.54,1.6,15.6,.4,2.8,2);
    const trim = box(rooftop,'Geo_stdco_16',-11.54,1.6,15.6,.3,2.8,2);
    const next = box(rooftop,'Geo_fence0_17',-11.54,1.6,17.7,.4,2.8,2);
    box(rooftop,'Geo_greenfloor2',-10.2,-.23,15.6,3.4,.06,12);
    box(rooftop,'Geo_Wood',0,-.1,15.6,17,.2,12);
    const shapes = [{type:'box',path:'bench',center:[-9.6,.47,13.63],
        halfAxes:[[.3,0,0],[0,.42,0],[0,0,.8]]}];
    return { ...buildCampusRoof(rooftop,garden,shapes), rooftop,garden,source,far,horizon,gate,trim,next };
}

test('roof replaces distant backdrops and a single fence bay, retaining the east wing', () => {
    const { rooftop,garden,source,far,horizon,gate,trim,next } = fixture();
    for (const hidden of [far,horizon,gate,trim]) assert.equal(hidden.visible,false);
    assert.equal(next.visible,true);
    assert.equal(source.parent,garden);
    const copy = rooftop.getObjectByName('campus-west-wing').getObjectByName(source.name);
    assert.notEqual(copy,source);
    assert.equal(copy.geometry,source.geometry);
    assert.equal(copy.material,source.material);
    assert.ok(rooftop.getObjectByName('campus-roof-stairs').geometry.index.count>1000);
});

test('walk up all four flights, through the west gate and back without a height jump', () => {
    const { sample, spawn } = fixture();
    const points = [[63.4,-79],[63.4,-57.4],[spawn.x,spawn.z]];
    let y = 3;
    for (const [from,to] of [[0,1],[1,2],[2,1],[1,0]]) {
        const [x,z] = points[from], [a,b] = points[to];
        const count = Math.ceil(Math.hypot(a-x,b-z)/.1);
        for (let i=1; i<=count; i++) {
            const next = sample(x+(a-x)*i/count,z+(b-z)*i/count,y);
            assert.notEqual(next,null);
            assert.ok(Math.abs((next ?? 3)-y)<.22);
            y = next ?? 3;
        }
        if (to===2) assert.ok(Math.abs(y-spawn.y)<1e-6);
    }
    assert.equal(y,3);
    assert.ok(Math.abs(sample(spawn.x,spawn.z)-spawn.y)<1e-6);
});

test('stairs prevent lateral entry and the rooftop retains bench and fence collisions', () => {
    const { sample } = fixture();
    const {x,y,z} = campusRoofPose;
    const mid = sample(63.4,-68);
    assert.ok(mid>3 && mid<y);
    assert.equal(sample(63.4,-68,3),null);
    assert.equal(sample(62.1,-68,mid),null);
    assert.equal(sample(64.7,-68,mid),null);
    assert.equal(sample(x-9.6,z+13.63,y-.2),null);
    assert.equal(sample(x-11.54,z+17.7,y-.2),null);
    const gate = sample(x-11.54,z+15.6,y);
    assert.ok(gate>12.6 && gate<13.02);
});

test('the new wing blocks street entry but leaves the northern approach and old campus to the caller', () => {
    const { sample } = fixture();
    assert.equal(sample(70,-60,3),null);
    assert.equal(sample(86,-71,3),undefined);
    assert.equal(sample(58,-60,3),undefined);
    for (let x=70; x<=94; x+=.1) assert.equal(sample(x,-102+(x-70)/3,3),undefined);
});

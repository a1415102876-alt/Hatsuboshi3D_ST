import test from 'node:test';
import assert from 'node:assert/strict';
import { campusLocation, campusMapPose } from '../exploration-campus-map.js';

test('the six campus landmarks line up with the unlabelled Player map', () => {
    for (const [name,x,y,z,u,v] of [
        ['正门',1,1.6,0,533,496],
        ['中庭',1,-0.23,-108,675,326],
        ['天台',77.3,14.4,-73,713,423],
        ['花园',100,4.6,-94,797,386],
        ['花园',115,4.6,-107,844,359],
        ['花园',115,4.6,-81,817,427],
        ['操场',-169,4.6,-85,322,312],
        ['礼堂',-119,4.6,-216,511,176],
    ]) {
        const pose = { x,y,z };
        const point = campusMapPose(pose);
        assert.equal(campusLocation(pose), name);
        assert.ok(Math.hypot(point.x-u,point.y-v) < 0.1, name);
    }
    assert.equal(campusLocation({x:86,y:4.6,z:-71}), '校舍');
    assert.equal(campusLocation({x:-59,y:4.6,z:-160}), '连桥');
});

test('forward motion follows the oblique avenue, bridge and running track', () => {
    for (const [x,z,endX,endZ,sx,sy] of [
        [1,0,1,-108,1,-1],
        [-35,-138,-83.34,-182,-1,-1],
        [-84,-95,-169,-85,-1,-1],
    ]) {
        const yaw = Math.atan2(endX-x,z-endZ);
        let previous = campusMapPose({x,z,yaw});
        for (let i=1; i<=40; ++i) {
            const pose = {x:x+(endX-x)*i/40,z:z+(endZ-z)*i/40,yaw};
            const next = campusMapPose(pose);
            assert.ok(sx*(next.x-previous.x)>0 && sy*(next.y-previous.y)>0);
            assert.ok(sx*Math.sin(next.angle)>0 && -sy*Math.cos(next.angle)>0);
            const reverse = campusMapPose({...pose,yaw:yaw+Math.PI});
            assert.ok(Math.cos(reverse.angle-next.angle)<-0.999);
            previous = next;
        }
    }
});

test('a flying camera outside campus still has a finite arrow inside the map', () => {
    for (const x of [-9000,9000]) for (const z of [-9000,9000]) {
        const p = campusMapPose({x,z,yaw:1});
        assert.ok(p.x>0 && p.x<1000 && p.y>0 && p.y<550 && Number.isFinite(p.angle));
    }
});

import { planWalk } from './exploration-roam.js';

export const courtyardScene = 'env_3d_adv_courtyard-00-00-noon';

// The bench collider includes the back. Its local +Z is the forward
// direction. Offset to the centre of the cushion, then account for the
// hips moving 28 cm backwards relative to the root in the seated motion.
export function benchSeat({center,halfAxes}) {
    const [dx,,dz]=halfAxes[2];
    const yaw=Math.atan2(dx,dz);
    return {x:center[0]+.33*Math.sin(yaw),z:center[2]+.33*Math.cos(yaw),yaw};
}

function spot(id,x,z,tx,ty,tz,action) {
    return {id,x,z,look:{x:tx,y:ty,z:tz},action};
}

// The inner platforms and pond break direct paths across the plaza. A
// coarser outdoor grid keeps the same fine clearance test along every edge.
export const courtyardWalk=(clear,start,goal)=>planWalk(clear,start,goal,null,.72);

export function courtyardLayout(shapes) {
    const seats=shapes.filter(shape=>shape.type==='box' && /bench/i.test(shape.path)).map(benchSeat);
    const seat=seats.find(p=>Math.hypot(p.x-15.74,p.z-9.09)<.1);
    if (!seat) throw new Error('没有找到中庭东侧长椅');
    const spots=[
        spot('stage',2.88,7.34,.1,1.69,2.56,'在台下看舞台'),
        spot('monitor',-2.28,5.35,-1.13,.63,3.29,'在看舞台前的返听音箱'),
        spot('speaker',6.36,4.48,5.34,1.59,3.72,'在看舞台侧面的音箱'),
        spot('pond',0,-9.3,0,.4,-6.8,'在水池边看水面'),
        spot('east',11.9,-3.2,9,.6,-3.2,'在水池旁散步'),
        spot('west',-11.9,-3.2,-9,.6,-3.2,'在水池旁散步'),
        spot('lamp',14.18,10.14,15.1,2.35,10.66,'在看路旁的灯'),
    ];
    for (const x of [-1,1]) for (const z of [-1,1]) {
        spots.push(spot('steps',x*11.9,z*11.9,x*14.2,1.2,z*14.5,'在看通向校舍的台阶'));
    }
    for (const [x,z] of [[0,14],[0,-14],[-14,2],[14,2]]) {
        spots.push(spot('plaza',x,z,0,1.6,1.5,'在中庭的环道上看风景'));
    }
    return {
        seats,seat,spots,plan:courtyardWalk,
        player:{x:12.5,z:6.7},misuzu:{x:14.18,z:9.68,yaw:1.93},
        smallTalk:[
            ['美铃，你也来中庭休息呀？','嗯。这里吹过来的风很舒服。'],
            ['从这边看舞台，还挺像观众席的吧？','下次琴音上台时，我就站在这里看。'],
            ['今天光线这么好，要不要一起拍张照？','好呀。把后面的校舍也拍进去吧。'],
        ],
    };
}

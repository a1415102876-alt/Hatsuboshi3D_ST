// Positions are local to each scene, at eye height. The three outdoor
// anchors come from copied campus views. Exit facing back into the plaza.
const outside = (x,z,yaw) => ({x,y:4.55,z,yaw:yaw+Math.PI,pitch:-0.04});
const inside = (x,z,yaw) => ({x,y:1.55,z,yaw,pitch:-0.09});
const corridor = 'env_3d_adv_corridor-00-00-noon';

export const entrances = [
    {
        key:'special', name:'特教室', outside:outside(107.23089,-93.78387,14.184),
        rooms:[
            {id:'env_3d_lesson_vocalroom-00-00-noon', name:'声乐课教室',
                spawn:inside(-2.34,2.59,0.8), exit:[-3.54,2.59,1.05]},
            // The outer office is separated from the practice floor by a curtain.
            {id:'env_3d_lesson_visualroom-00-00-noon', name:'表现力课教室',
                spawn:inside(5.5,1.47,-1.3), exit:[6.9,1.47,1.2]},
            {id:'env_3d_lesson_danceroom-00-00-noon', name:'舞蹈课教室',
                spawn:inside(4,2.6,-0.95), exit:[4,3.8,1.05]},
            {id:'env_3d_adv_classroom-00-00-noon', name:'制作人科教室',
                spawn:inside(-2.42,-3.9,2.82), exit:[-2.42,-5.1,1.05]},
        ],
    },
    {
        key:'corridor-a', name:'学园走廊', outside:outside(85.40874,-86.10312,15.768),
        rooms:[{id:corridor, spawn:inside(-26.1,0,Math.PI/2), exit:[-29,-0.45,2.45]}],
    },
    {
        key:'corridor-b', name:'学园走廊', outside:outside(86.08983,-101.66904,18.824),
        rooms:[{id:corridor, spawn:inside(18.3,0,-Math.PI/2), exit:[21,0.6,2.5]}],
    },
];

export function entryFor(sceneId,key) {
    return entrances.find(door => door.key === key && door.rooms.some(room => room.id === sceneId));
}

export function nearbyDoor(sceneId,pose) {
    if (!pose || pose.fly) return;
    return entrances.find(door => {
        if (sceneId === 'campus') {
            const {x,y,z} = door.outside;
            return Math.abs(pose.y-y) < 0.8 && Math.hypot(pose.x-x,pose.z-z) <= 2.3;
        }
        const room = door.rooms.find(room => room.id === sceneId);
        if (!room || Math.abs(pose.y-room.spawn.y) >= 0.8) return false;
        const [x,z,radius] = room.exit;
        return Math.hypot(pose.x-x,pose.z-z) <= radius;
    });
}

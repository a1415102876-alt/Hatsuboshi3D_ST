// Passing remarks stay local, so a short encounter never waits on a chat API.
const greetings = {
    fktn:['制作人！嘿嘿，今天的琴音也很可爱吧？','呀，制作人！我正要去打工呢。'],
    amao:['你好，制作人。要我陪你走一段吗？','呵呵，制作人。今天也很有精神呢。'],
    ttmr:['……制作人。辛苦了。','啊，是你。……我有好好吃饭。'],
    kcna:['贵安，老师！今天也请多关照。','老师！呵呵，能在这里遇见您，真是太好了。'],
    shro:['制作人。今天的我，还有体力打招呼。','啊，制作人。呵呵，散步也挺难的。'],
    hski:['制作人！看好了，今天我也会拿第一！','哎呀，制作人！要和我比比脚力吗？'],
    hume:['制作人——！我刚刚还在找你呢！','啊，制作人！你看见我姐姐了吗？'],
    hrnm:['制作人君，辛苦啦。记得休息哦。','呵呵，制作人君。姐姐一眼就认出你了。'],
    ssmk:['嗨～P酱！今天也很忙呀？','欸，P酱！来，跟我打个招呼嘛～'],
    kllj:['啊，制作人……辛苦了！','制作人！我、我正要去练习。'],
    jsna:['辛苦了，制作人。今天发现好苗子了吗？','制作人，来得正好。陪我巡视一下吧。'],
    hmsz:['……制作人。呵呵，找到你了。','制作人，要不要一起慢慢走？'],
    atbm:['制作人，辛苦了。走路时别看手机。','啊，是你。今天倒是挺有精神。'],
    krnh:['哟，美铃的制作人。真巧。','又碰面了啊。美铃还好吗？'],
};

const reach = 6.8, rearmDistance = 10, cooldown = 25, pause = 1.25;
const actorCone = Math.cos(68*Math.PI/180), playerCone = Math.cos(43*Math.PI/180);

// The camera faces -Z at zero yaw. Character models face +Z. The camera
// position is already at eye height whereas the route supplies foot height.
function attention(actor,player,distance) {
    const dx = (player.x-actor.x)/distance, dz = (player.z-actor.z)/distance;
    const facing = dx*Math.sin(actor.yaw)+dz*Math.cos(actor.yaw);
    const inView = dz*Math.cos(player.yaw)-dx*Math.sin(player.yaw);
    if (facing<actorCone || inView<playerCone) return Infinity;
    const elevation = Math.atan2(actor.y+1.43-player.y,distance);
    if (Math.abs(elevation-(player.pitch ?? 0))>.54) return Infinity;
    return distance + 3*(1-inView) + (1-facing);
}

export function createCampusGreeting(random=Math.random) {
    const encounters = new Map();
    let now=0, nextCheck=0, nextLine=0, active=null;
    function finish() {
        active = null;
        nextLine = now+pause;
        return null;
    }
    return function tick(dt,actors,player,canSee,allowGreeting=true) {
        now += dt;
        if (player.fly) return active ? finish() : null;
        // Looking away, unloading a model or waiting nearby is not a
        // second encounter. Track departures even during another line.
        for (const actor of actors) {
            const previous = encounters.get(actor.id);
            if (previous && !previous.left && Math.hypot(actor.x-player.x,actor.z-player.z)>=rearmDistance &&
                Math.hypot(player.x-previous.x,player.z-previous.z)>=4) {
                previous.left = true;
            }
        }
        if (active) {
            active.elapsed += dt;
            const speaker = actors.find(a=>a.id===active.id);
            if (active.elapsed>=active.duration || !speaker?.ready || speaker.busy ||
                Math.hypot(speaker.x-player.x,speaker.z-player.z)>rearmDistance ||
                Math.abs(speaker.y+1.5-player.y)>2) return finish();
            if (now>=nextCheck) {
                nextCheck=now+.12;
                if (!canSee(speaker,player)) return finish();
            }
            return active;
        }
        if (!allowGreeting || now<nextLine || now<nextCheck) return null;
        nextCheck = now+.12;
        const candidates=[];
        for (const actor of actors) {
            const previous = encounters.get(actor.id);
            const distance = Math.hypot(actor.x-player.x,actor.z-player.z);
            if (actor.busy || actor.event || !actor.ready || !greetings[actor.id] || distance<.2 || distance>reach ||
                Math.abs(actor.y+1.5-player.y)>1.5 ||
                (previous && (!previous.left || now<previous.until))) continue;
            const score = attention(actor,player,distance);
            if (Number.isFinite(score)) candidates.push({actor,score});
        }
        // Check occlusion last, starting with the closest mutual glance.
        // Only one speaker can own the greeting at any point.
        candidates.sort((a,b)=>a.score-b.score);
        const chosen = candidates.find(({actor})=>canSee(actor,player));
        if (!chosen) return null;
        const id = chosen.actor.id, choices = greetings[id], previous = encounters.get(id);
        const index = previous ? (previous.index+1)%choices.length : Math.floor(random()*choices.length);
        encounters.set(id,{left:false,until:now+cooldown,index,x:player.x,z:player.z});
        const text = choices[index];
        active = {id,text,elapsed:0,duration:Math.min(3.2,2.25+text.length*.045)};
        return active;
    };
}

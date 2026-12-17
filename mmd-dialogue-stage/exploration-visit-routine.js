import { clearSegment, planWalk } from './exploration-roam.js';
import { inTalkRange, seatClearance, seated } from './exploration-visit-approach.js';
import { wrapAngle } from './exploration-visit-gaze.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const angle = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const pair = p => [p.x,p.z];
const spot = (id,x,z,tx,ty,tz) => ({id,x,z,look:{x:tx,y:ty,z:tz}});
// Standing marks and eye targets are both in classroom-local metres. The
// points on the furniture itself are for looking at, never for pathfinding.
export const classroomSpots = [
    spot('board',-2.25,-2.85,-3.35,1.36,-3.23),
    spot('poster',-2.94,-1.16,-3.87,1.31,-1.23),
    spot('desk',-2.46,-.11,-1.49,.71,-.12),
    spot('shelf',.57,-2.53,1.47,1.41,-2.61),
    spot('bag',.51,.12,1.25,.52,.02),
    spot('window',-1.11,3.4,-1.11,1.58,4.50),
];

const classroomTalk = [
    ['美铃，你练习前也会紧张吗？','嗯。所以我会先慢慢呼吸。'],
    ['刚才那段旋律，是你在哼吗？','被琴音听见了呀。'],
    ['窗边的光线真好，拍照肯定好看！','那，待会儿一起拍一张吧。'],
];
const activities = {
    board:'在看入口旁的白板', poster:'在看黑板上的海报', desk:'在看长桌上的资料',
    shelf:'在看书柜里的书', bag:'在看沙发旁的书包', window:'在看窗外',
};
function turn(p,desired,dt) {
    const diff = wrapAngle(desired-p.yaw);
    p.yaw += Math.max(-dt*3.6,Math.min(dt*3.6,diff));
    return Math.abs(diff);
}

// Only actors with a job are autonomous. A private conversation takes its
// participant out of the schedule while the other actor carries on.
export function createVisitRoutine({walk,space,player,k,m,seat:initialSeat,layout,standDuration,lookDuration,random=Math.random}) {
    const outside=!!layout;
    const {spots=classroomSpots,smallTalk=classroomTalk,plan=planWalk,seats=[initialSeat]}=layout || {};
    const chairs=seats.map(seat=>({id:'chair',seat,
        x:seat.x+Math.sin(seat.yaw)*seatClearance,z:seat.z+Math.cos(seat.yaw)*seatClearance}));
    const startChair=chairs.find(p=>p.seat===initialSeat) || chairs[0];
    let front=startChair, seat=front.seat;
    const jobs = new Map();
    const other = p => p===m ? k : hasMisuzu ? m : null;
    const range = (a,b) => a+(b-a)*random();
    let hasMisuzu=false, nextChat=0, topic=0, chatTime=null, stow=0;
    function reset() {
        jobs.clear();
        front=startChair;
        seat=front.seat;
        hasMisuzu=false;
        chatTime=null;
        nextChat=topic=stow=0;
    }
    function phase(j,type,mode,duration=0) {
        j.type=type;
        j.time=0;
        j.duration=duration;
        j.p.mode=mode;
        j.p.speed=0;
        j.p.lookAt=null;
    }
    function pause(j,seconds) {
        j.spot=null;
        phase(j,'pause',seated(j.p)?'sit':'idle',seconds);
    }
    function begin(together) {
        if (together && !hasMisuzu) nextChat=1.65;
        hasMisuzu=together;
        stow=0;
        for (const p of together ? [k,m] : [k]) {
            if (jobs.has(p)) continue;
            const j={p, wantsSeat:p===k, glance:1.5, noticed:true};
            jobs.set(p,j);
            if (p.mode==='phone') phase(j,'phone','phone',range(10,17));
            else pause(j,p===k ? 2.35 : 2.95);
        }
    }
    function canTalk(p) {
        const j=jobs.get(p);
        return !['sitDown','stand','stepOut'].includes(j?.type) && inTalkRange(walk,p,player);
    }
    function audience() {
        const a=canTalk(k), b=hasMisuzu && canTalk(m);
        if (a && b && inTalkRange(walk,k,m)) return 'both';
        if (b && (!a || distance(m,player)<distance(k,player))) return 'hmsz';
        return a ? 'fktn' : null;
    }
    function activity(who) {
        if (chatTime!==null) {
            const [question,reply]=smallTalk[topic];
            let text='琴音和美铃刚才在一起聊天。';
            if (chatTime>=.85) text+='琴音说「'+question+'」';
            if (chatTime>=3.98) text+='美铃说「'+reply+'」';
            return text;
        }
        const describe=p=>{
            const j=jobs.get(p);
            if (j?.type==='observe') return j.spot.action || activities[j.spot.id];
            const sitting=outside ? '坐在中庭长椅上' : '坐在折椅上';
            if (p.mode==='phone') return sitting+'看手机，现在抬头把手机收了起来';
            if (seated(p)) return sitting;
            if (p.mode==='walk') return (outside?'在中庭散步':'在教室里走动')+'，听到招呼停了下来';
            return '';
        };
        return [[k,'fktn','琴音'],[m,'hmsz','美铃']].map(([p,id,name])=>{
            if (who!=='both' && who!==id) return '';
            const action=describe(p);
            return action ? name+action+'。' : '';
        }).join('');
    }
    function engage(who) {
        if (chatTime!==null) endChat();
        for (const [p,j] of jobs) {
            if (who!=='both' && who!==(p===k?'fktn':'hmsz')) {
                if (j.spot?.id==='visit') pause(j,1.4);
                continue;
            }
            jobs.delete(p);
            p.speed=0;
            p.lookAt=player;
            if (p.mode==='phone' || p.mode==='takePhone' || p.mode==='look') {
                const left=p.mode==='takePhone' ? j.time : p.mode==='look' ? lookDuration-j.time : lookDuration;
                stow=Math.max(.01,left);
                p.mode='look';
            } else p.mode=seated(p)?'sit':'idle';
        }
    }
    function chairBusy() {
        return ['sitDown','stand','stepOut'].includes(jobs.get(k)?.type);
    }
    function blocksPlayer(q) {
        return chairBusy() && (distance(q,front)<.71 || distance(q,seat)<.71);
    }
    function chairFree(mark=front) {
        return [player,other(k)].every(o=>!o || (distance(o,mark)>.73 && distance(o,mark.seat)>.73));
    }
    function clearFor(p) {
        const o=other(p);
        // An arrival can put someone slightly inside the usual personal
        // space. Let them walk away without accepting a closer step.
        const gap=Math.min(.72,distance(p,player)-.001);
        const gapOther=o ? Math.min(.73,distance(p,o)-.001) : 0;
        const reserve=p===m && chairBusy();
        return (x,z)=>space.clear(x,z) && Math.hypot(x-player.x,z-player.z)>=gap
            && (!o || Math.hypot(x-o.x,z-o.z)>=gapOther)
            && (!reserve || !blocksPlayer({x,z}));
    }
    function headTo(j,dest) {
        const o=other(j.p);
        const taken=jobs.get(o)?.spot;
        if (taken && distance(dest,taken)<.85) return false;
        const path=plan(clearFor(j.p),pair(j.p),pair(dest));
        if (!path.length) return false;
        j.path=path.map(([x,z])=>({x,z}));
        j.spot=dest;
        phase(j,'walk','idle');
        return true;
    }
    function pick(j) {
        const {p}=j;
        if (p===k && j.wantsSeat) {
            const available=chairs.filter(mark=>chairFree(mark)).sort((a,b)=>distance(a,p)-distance(b,p));
            for (const mark of available.slice(0,3)) {
                if (!headTo(j,mark)) continue;
                front=mark;
                seat=mark.seat;
                return;
            }
        }
        // Prefer a nearby, unoccupied activity; occasionally cross the room.
        const choices=spots.filter(s=>s!==j.last && distance(s,p)>(outside?3:.95))
            .map(s=>({s,cost:distance(s,p)+random()*(outside?15:6)}))
            .sort((a,b)=>a.cost-b.cost);
        for (const {s} of choices.slice(0,4)) if (headTo(j,s)) return;
        pause(j,range(1.4,2.5));
    }
    function walkStep(j,dt) {
        const {p,path}=j, q=path[0];
        if (turn(p,angle(p,q),dt)>.44) {
            p.speed=0;
            p.mode='idle';
            return;
        }
        const left=distance(p,q);
        const pace=outside ? 1.35 : 1.02;
        const speed=path.length===1 ? Math.min(pace,Math.max(.36,left*4)) : pace;
        const t=Math.min(1,dt*speed/Math.max(left,.0001));
        const x=p.x+(q.x-p.x)*t, z=p.z+(q.z-p.z)*t;
        if (!clearSegment(clearFor(p),pair(p),[x,z])) {
            // The player or another actor moved into a previously valid path.
            phase(j,'yield','idle',p===k ? .42 : .86);
            return;
        }
        Object.assign(p,{x,z,speed,mode:'walk'});
        if (left<.001 || t===1) path.shift();
        if (!path.length) {
            if (j.spot.id==='visit') return startChat();
            phase(j,'align','idle');
        }
    }

    function startChat() {
        const a=jobs.get(k), b=jobs.get(m);
        if (!a || (k.mode!=='idle' && !seated(k)) || !inTalkRange(walk,k,m)) {
            if (b) pause(b,1.5);
            return;
        }
        phase(a,'chat',k.mode==='phone' ? 'look' : seated(k) ? 'sit' : 'idle');
        phase(b,'chat','idle');
        chatTime=0;
    }
    function endChat() {
        for (const j of jobs.values()) pause(j,range(.8,1.7));
        topic=(topic+1)%smallTalk.length;
        nextChat=range(32,48);
        chatTime=null;
    }
    function meet() {
        const a=jobs.get(k), b=jobs.get(m);
        if (!a || !b || m.mode!=='idle' || !['pause','observe'].includes(b.type)) return;
        const onBench=outside && seated(k);
        if (!(k.mode==='idle' || onBench) || !['pause','observe','phone'].includes(a.type)) return;
        if (onBench && Math.abs(wrapAngle(angle(k,m)-k.yaw))>1.1 && distance(k,m)<1.7) return;
        if (inTalkRange(walk,k,m)) return startChat();
        nextChat=5;
        // Choose a free mark beside Kotone, on the same side of the desk.
        for (const offset of onBench ? [.65,-.65,0] : [0,.8,-.8,1.6,-1.6,2.4,-2.4,Math.PI]) {
            const yaw=(onBench ? k.yaw : angle(k,m))+offset;
            const dest={id:'visit',x:k.x+1.28*Math.sin(yaw),z:k.z+1.28*Math.cos(yaw)};
            if (!inTalkRange(walk,k,dest) || !headTo(b,dest)) continue;
            return;
        }
    }
    function talk(dt) {
        chatTime+=dt;
        if (k.mode==='look' && chatTime>=lookDuration) k.mode='sit';
        for (const [p,o] of [[k,m],[m,k]]) {
            if (!seated(p)) turn(p,angle(p,o),dt);
            p.lookAt={x:o.x,z:o.z,y:seated(o)?1:1.36};
        }
        if (chatTime>=7.1) return endChat();
        if (chatTime<.85 || (chatTime>3.65 && chatTime<3.98) || chatTime>6.8) return;
        const first=chatTime<3.98;
        return {id:first?'fktn':'hmsz', text:smallTalk[topic][first?0:1]};
    }
    function run(j,dt) {
        const {p}=j;
        j.time+=dt;
        const waitingForFriend=p===k && jobs.get(m)?.spot?.id==='visit';
        const done=j.time>=j.duration && !waitingForFriend;
        if (j.type==='walk') return walkStep(j,dt);
        if (j.type==='yield' && done) {
            if (!headTo(j,j.spot)) pause(j,range(1.1,2.0));
        } else if (j.type==='align') {
            const chair=j.spot===front;
            if (turn(p,chair?seat.yaw:angle(p,j.spot.look),dt)>.04) return;
            if (chair) {
                if (!chairFree()) return pause(j,1.3);
                p.yaw=seat.yaw;
                phase(j,'sitDown','sitDown',standDuration);
            } else {
                j.last=j.spot;
                j.wantsSeat=true;
                phase(j,'observe','idle',range(5,9));
            }
        } else if (j.type==='sitDown' || j.type==='stepOut') {
            // Only the reserved last step may enter the chair's footprint.
            const t=Math.min(1,j.time/(j.type==='sitDown' ? .58 : j.duration));
            const progress=j.type==='sitDown' ? t*t*(3-2*t) : 1-t;
            p.x=front.x+(seat.x-front.x)*progress;
            p.z=front.z+(seat.z-front.z)*progress;
            if (j.type==='stepOut') p.speed=seatClearance/j.duration;
            if (done) {
                if (j.type==='sitDown') phase(j,'takePhone','takePhone',lookDuration);
                else pause(j,.4);
            }
        } else if (j.type==='pause' && done) {
            if (seated(p)) phase(j,'takePhone','takePhone',lookDuration);
            else pick(j);
        } else if (j.type==='observe') {
            p.lookAt=j.spot.look;
            if (done) pick(j);
        } else if (j.type==='takePhone' && done) {
            phase(j,'phone','phone',range(10,17));
        } else if (j.type==='phone') {
            p.lookAt=null;
            if (done && chairFree()) phase(j,'stow','look',lookDuration);
        } else if (j.type==='stow' && done) {
            if (!chairFree()) return pause(j,2);
            j.wantsSeat=false;
            phase(j,'stand','stand',standDuration);
        } else if (j.type==='stand' && done) {
            phase(j,'stepOut','walk',.46);
        }
        if (!['observe','pause','phone'].includes(j.type)) return;
        // A single glance on approach. Don't stare indefinitely at a
        // stationary player or turn a seated character through the chair.
        const d=distance(p,player);
        if (d>2.05) j.noticed=false;
        if (!j.noticed && d<1.7 && Math.abs(wrapAngle(angle(p,player)-p.yaw))<1.4 && canTalk(p)) {
            j.glance=range(1.25,2.2);
            j.noticed=true;
        }
        j.glance-=dt;
        if (j.glance>0 && d<2 && Math.abs(wrapAngle(angle(p,player)-p.yaw))<1.4) p.lookAt=player;
        else if (j.type==='pause') p.lookAt=null;
    }
    function tick(dt) {
        if (stow>0) {
            stow-=dt;
            if (stow<=0) k.mode='sit';
        }
        if (jobs.size===2 && chatTime===null) {
            nextChat-=dt;
            if (nextChat<=0) meet();
        }
        if (chatTime!==null) return talk(dt);
        for (const j of jobs.values()) run(j,dt);
    }
    return {begin,reset,engage,tick,audience,activity,blocksPlayer,active:p=>jobs.has(p)};
}

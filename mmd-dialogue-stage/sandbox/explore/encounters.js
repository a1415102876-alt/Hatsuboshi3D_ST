import { createInitialRelations, getRelation } from '../sandbox-free-relations.js?v=20261208-free-relations-v2';

const closeFriends = 60;

// Competition between friends can be intense without being hostile.
export function chooseEncounter(relation, roll) {
    const {affinity = 10, tension = 0} = relation || {};
    if (affinity >= closeFriends) return roll < .48 ? 'stroll' : 'chat';
    if (affinity >= 40) return roll < .2 ? 'stroll' : roll < .7 ? 'chat' : 'ignore';
    if (affinity < 20 && tension >= 60) return roll < .2 ? 'argue' : 'ignore';
    return roll < (affinity < 0 ? .05 : .25) ? 'chat' : 'ignore';
}

const exchanges = {
    chat: [
        ['刚才那首歌叫什么呀？', '我找找，等会儿发给你。'],
        ['你也刚下课？', '嗯，差点把笔记本落在教室里。'],
        ['听说食堂出了新甜点。', '草莓布丁？', '对！你吃过啦？', '还没，昨天去晚了。'],
    ],
    practice: [
        ['副歌那段，今天跟上了吗？', '当然。下次一起跳一遍？'],
        ['下次练习还比吗？', '比呀！这次我先挑歌。'],
    ],
    stroll: [
        ['要不要一起走一段？', '好呀，正好有件事想跟你说。'],
        ['等一下，我跟你顺路！', '那就一起走吧。'],
        ['还有点时间，去转转？', '嗯，慢慢走吧。'],
    ],
    argue: [
        ['刚才为什么突然抢拍？', '是你慢了半拍吧。', '我可有在数拍子！', '那回去听录音。'],
        ['你又擅自改动作了？', '那样跳才跟得上。', '至少先跟我说一声啊。'],
    ],
};

export function encounterLines(kind, relation, roll) {
    if (kind === 'ignore') return [];
    const rivals = kind === 'chat' && relation?.affinity >= 40 && relation.tension >= 45;
    const options = rivals ? exchanges.practice : exchanges[kind];
    return [...options[Math.min(options.length - 1, Math.floor(roll * options.length))]];
}

// Use the cast IDs directly for cooldowns, including guests outside the relation graph.
const pairKey = (a,b) => [a.id,b.id].sort().join(':');

export function createEncounterPlanner({state, random = Math.random} = {}) {
    const world = state ?? {relations:createInitialRelations()};
    const pairUntil = new Map(), actorUntil = new Map();

    function available(a,b,now) {
        return !(actorUntil.get(a.id)>now || actorUntil.get(b.id)>now || pairUntil.get(pairKey(a,b))>now);
    }

    function choose(actors, now, canMeet) {
        const free = actors.filter(a => a.id);
        const candidates = [];
        for (let i = 0; i < free.length; i++) {
            const a = free[i];
            for (let j = i+1; j < free.length; j++) {
                const b = free[j];
                if (a.id === b.id || a.zone !== b.zone || Math.abs(a.y-b.y) > 1.2) continue;
                const distance = Math.hypot(a.x-b.x, a.z-b.z);
                if (distance > 15 || !available(a,b,now)) continue;
                const relation = getRelation(world,a.id,b.id);
                if (distance > 4.5 && !(relation?.affinity >= closeFriends)) continue;
                candidates.push({a,b,distance,relation});
            }
        }
        // Check walkability last. A blocked shortcut must not hide another viable pair.
        candidates.sort((x,y) => x.distance-y.distance);
        for (const {a,b,relation} of candidates) {
            if (!canMeet(a,b)) continue;
            const kind = chooseEncounter(relation,random());
            return {a,b,kind,lines:encounterLines(kind,relation,random())};
        }
        return null;
    }

    function complete(a,b,now) {
        pairUntil.set(pairKey(a,b),now+75);
        actorUntil.set(a.id,now+10);
        actorUntil.set(b.id,now+10);
    }
    return {choose,complete,available};
}

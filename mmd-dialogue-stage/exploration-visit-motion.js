import { BEAT_CUE_ALIASES, BEAT_KEEP_CUE, resolveBeatCueAlias } from './beat-cues.js';
import { parsePortraitCue, selectPortraitPerformance } from './portrait-cues.js';
import { motionAssetUrls, motionAvailability } from './library-client.js';

// Locomotion, seating and props belong to the room. Only offer the director
// gestures which can be performed at the actor's current position.
const gestures = [
    'idle','greet','ojigi','henji','yes','no','ask','think','kohon','yubisasi',
    'glad','anshin','tereru','odoroku','doya','akireru','angry','sad','cry',
    'kuyashigaru','koufun','yaruki','kobiru',BEAT_KEEP_CUE,
];
export const visitCues = Object.freeze({
    talk:'自然说话', 'talk-neutral':'普通交谈', 'talk-inspecting':'打量', 'talk-excited':'兴奋地说',
    'talk-concerned':'担心地说', 'talk-proud':'自信地说',
    ...Object.fromEntries(gestures.map(key=>[key,BEAT_CUE_ALIASES[key]])),
});
export const visitCuePrompt = '本场可选 cue：' +
    Object.entries(visitCues).map(([key,label])=>key+'（'+label+'）').join('、')+'。';

export function visitCue(value) {
    return Object.hasOwn(visitCues,value) ? value : 'talk';
}

export function visitMotionCatalog(items, indexByPack) {
    return items.filter(item=>item.scope==='all' && !item.additive && motionAvailability(item,indexByPack).ready);
}

export function selectVisitMotion(line, catalog, config, indexByPack, options={}) {
    const key = visitCue(line.cue);
    if (key===BEAT_KEEP_CUE || key==='idle') return null;
    const name = config.idols.find(idol=>idol.id===line.id)?.name;
    if (!name) return null;
    const cue = parsePortraitCue(name+'('+resolveBeatCueAlias(key,line.face)+')','dialogue',line.id);
    const item = selectPortraitPerformance(cue,catalog,line.id,options);
    if (!item?.body) return null;
    const files = motionAssetUrls(item,config,indexByPack);
    const body = files.find(file=>file.kind==='body' && !file.guessed);
    const face = files.find(file=>file.kind==='face' && !file.guessed);
    return body ? {body,face,loop:item.phase==='lp'} : null;
}

// A producer turn has no new cue. Keep the current action (including its
// playback time) and discard any request for a line the player skipped.
export function queueVisitBeat(pose, motions, line) {
    if (line?.cue===BEAT_KEEP_CUE) return;
    pose.pendingPerformance = null;
    if (!line) return;
    if (line.cue==='idle') pose.performance = null;
    else pose.pendingPerformance = motions.take(line,pose.mode==='sit' || pose.mode==='look');
}

export function applyReadyBeat(pose) {
    if (!pose.pendingPerformance?.clip) return;
    pose.performance = pose.pendingPerformance;
    pose.pendingPerformance = null;
}

// Reserve a variant once, even if a prefetched beat is presented much later.
// Loading only fills its own slot, never an actor's currently playing action.
export function createVisitPerformances(select, load) {
    const planned = new WeakMap();
    let lastBody = '';
    function prepare(line, seated=false) {
        const previous = planned.get(line);
        if (previous?.slot.seated===seated) return previous.slot;
        // A prefetched line can outlive a walk back to the chair. Keep its
        // chosen gesture, but recompose the lower body for the new posture.
        const item = previous?.item || select(line,{avoidBody:lastBody});
        if (!item) return null;
        lastBody = item.body.id;
        const slot = {cue:visitCue(line.cue), loop:item.loop, seated, clip:null};
        planned.set(line,{item,slot});
        load(item,seated).then(clip=>{ slot.clip=clip; }).catch(()=>{
            // The base pose, subtitles and speech still work if an asset is missing.
            console.warn('教室对话动作加载失败',line.id,slot.cue);
        });
        return slot;
    }
    return {
        prepare,
        take(line, seated) {
            const slot = prepare(line,seated);
            planned.delete(line);
            return slot;
        },
    };
}

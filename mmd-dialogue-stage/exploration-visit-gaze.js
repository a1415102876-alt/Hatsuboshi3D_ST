// A line owns the gaze until the next conversational event. Mouth motion
// can stop, restart with delayed audio or be skipped without changing it.
export function dialogueGaze(previous, { phase, line, together, pendingText }) {
    if (phase==='entering') return {fktn:'hmsz', hmsz:'player'};
    if (!previous || !together || (phase==='waiting' && pendingText)) {
        previous = {fktn:'player', hmsz:'player'};
    }
    if (phase!=='line' || !together || !['fktn','hmsz'].includes(line?.id)) return previous;
    const other = line.id==='fktn' ? 'hmsz' : 'fktn';
    // Only someone being addressed needs to turn. A bystander can keep
    // listening without looking back and forth at every speaker change.
    if (line.to===other || line.to==='all') return {[line.id]:line.to, [other]:line.id};
    return {...previous, [line.id]:'player'};
}

const bearing = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
export const wrapAngle = radians => Math.atan2(Math.sin(radians),Math.cos(radians));

export function gazePoint(to, actor, player, other) {
    if (!other || to==='player') return player;
    const y = other.mode==='sit' ? 1 : 1.36;
    if (to!=='all') return {x:other.x, y, z:other.z};
    // Split attention by angle so the more distant listener doesn't
    // dominate. If they stand on opposite sides, use the producer.
    const a = bearing(actor,player);
    const span = wrapAngle(bearing(actor,other)-a);
    if (Math.abs(span)>2.1) return player;
    const middle = a + span/2;
    return {x:actor.x+1.4*Math.sin(middle), y:(player.y+y)/2, z:actor.z+1.4*Math.cos(middle)};
}

export function idleYaw(actor, player, other, dt) {
    // Keep a common stance for a three-way conversation. Let the neck
    // handle small changes and turn the body only for a wider angle.
    const target = bearing(actor,actor.lookAt);
    let desired = target;
    if (other) {
        const a = bearing(actor,player);
        const span = wrapAngle(bearing(actor,other)-a);
        if (Math.abs(span)<=2.1) {
            const offset = wrapAngle(a + span/2 - target);
            desired += Math.max(-.62,Math.min(.62,offset));
        }
    }
    const step = wrapAngle(desired-actor.yaw)*(1-Math.exp(-dt*4));
    return actor.yaw + Math.max(-dt*1.9,Math.min(dt*1.9,step));
}

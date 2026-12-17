import { entryFor, entrances } from '../../exploration-doors.js';
import { standingHeight } from '../../exploration-scene-space.js';
import { exploreLocationId, getExplorePlace } from './places.js';

// A camera view is disposable. Only a caller holding the sandbox state can
// decide whether the player has arrived and charge travel time.
function copyPose(pose) {
    if (!pose) return;
    const {x,y,z,yaw,pitch} = pose;
    if (![x,y,z,yaw,pitch].every(Number.isFinite)) return;
    return {x,y,z,yaw,pitch:Math.max(-1.5,Math.min(1.5,pitch)),fly:!!pose.fly};
}

function validPose(space, saved) {
    const pose = copyPose(saved);
    if (pose) {
        const y = pose.fly ? pose.y : standingHeight(space,pose.x,pose.z,pose.y);
        if (Number.isFinite(y)) return {...pose,y};
    }
}

export function placeView(space, saved) {
    return validPose(space,saved) || {...space.spawn,fly:!!space.flyOnly};
}

// The host supplies a checkpoint from the same save slot. Legacy saves
// need only a location ID. Flight is preview-only.
export function viewForWorld(world, checkpoint) {
    const place = getExplorePlace(world?.locationId);
    if (!place) return null;
    if (checkpoint?.locationId !== place.locationId || checkpoint.sceneId !== place.sceneId ||
        checkpoint.zone !== place.zone || checkpoint.pose?.fly) return place;
    const pose = copyPose(checkpoint.pose);
    const via = entryFor(place.sceneId,checkpoint.via)?.key || place.via;
    return pose ? {...place,via,pose} : place;
}

export function checkpointForWorld(world, view) {
    if (!view?.locationId || view.locationId !== world?.locationId || view.pose?.fly ||
        exploreLocationId(view) !== view.locationId) return null;
    const {locationId,sceneId,zone,via} = view;
    const pose = copyPose(view.pose);
    return pose ? {locationId,sceneId,zone,via,pose} : null;
}

function land(layer, target) {
    const {sceneId,zone = '',via = ''} = target;
    const outdoor = sceneId === 'campus';
    const door = outdoor ? entrances.find(item => item.key === via) : entryFor(sceneId,via);
    if (via && !door) throw new Error('入口与场景不匹配');
    if (zone && (!outdoor || door)) throw new Error('不能同时指定入口与区域');
    const room = door?.rooms.find(item => item.id === sceneId);
    let space = layer.space;
    const spawn = outdoor ? space.spawns?.[zone] : room?.spawn;
    if (zone && !spawn) throw new Error('未找到区域落点');
    if (spawn) {
        const landing = validPose(space,spawn);
        if (!landing) throw new Error('入口落点无法站立');
        space = {...space,spawn:landing};
    }
    const pose = outdoor && door ? validPose(space,door.outside) : placeView(space,target.pose);
    if (!pose) throw new Error('门外落点无法站立');
    return {layer,sceneId,zone,via:door?.key || '',entry:outdoor ? null : door,
        locationId:exploreLocationId({sceneId,zone}),space,pose};
}

// load prepares an isolated layer. present synchronously renders its first
// frame. A failed or superseded load must never publish the destination.
export function createExploreSession({load, present}) {
    let active = null, parked = null, pending = null, disposed = false;
    function cancel() {
        const previous = pending;
        pending = null;
        previous?.abort();
    }
    async function open(target) {
        if (disposed) throw new Error('探索视图已关闭');
        if (!target?.sceneId) throw new Error('缺少目标场景');
        cancel();
        const request = new AbortController();
        pending = request;
        const previous = active;
        const reuse = target.sceneId === previous?.sceneId ? previous.layer :
            target.sceneId === 'campus' ? parked : null;
        let layer, next, presenting = false;
        try {
            layer = reuse || await load(target,request.signal);
            if (request.signal.aborted) {
                if (!reuse) layer?.dispose();
                return null;
            }
            next = land(layer,target);
            presenting = true;
            present(next);
        } catch (error) {
            if (!reuse) layer?.dispose();
            if (request.signal.aborted) return null;
            if (presenting && previous) present(previous);
            throw error;
        } finally {
            if (pending === request) pending = null;
        }
        active = next;
        // The indoor scene has its own Three.js scene. Keeping the campus
        // here preserves the crowd and its GPU assets across a door trip.
        if (parked === layer) parked = null;
        if (previous?.sceneId === 'campus' && next.entry) parked = previous.layer;
        if (previous && previous.layer !== layer && previous.layer !== parked) previous.layer.dispose();
        if (!next.entry && parked) {
            parked.dispose();
            parked = null;
        }
        return active;
    }
    function dispose() {
        if (disposed) return;
        disposed = true;
        cancel();
        active?.layer.dispose();
        parked?.dispose();
        active = parked = null;
    }
    return {open,cancel,dispose,get active(){return active;},get loading(){return !!pending;}};
}

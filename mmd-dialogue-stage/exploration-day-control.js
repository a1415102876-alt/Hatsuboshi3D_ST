import { FREE_SANDBOX_STORAGE_KEY, readFreeSandboxSave } from './sandbox/sandbox-free-core.js?v=20261213-debut-v2';
import { createDayPanel } from './exploration-day-panel.js';
import { advanceSchool, closing, enterPlace, rememberProducer, schoolAction } from './sandbox/explore/day.js';
import { copyDay, daySnapshot, demoDay, nextSchoolDay, playerPlace } from './sandbox/explore/agenda.js';
import { getExplorePlace } from './sandbox/explore/places.js';
import { readSchoolDay, saveSchoolDay } from './sandbox/explore/day-save.js';

const modeKey='hatsuExploreDaySourceV1';
const secondsPerMinute=6;

// This page is a separate simulation. Importing never hands the official
// save object, its storage key or its chat history to a running character.
export function createDayControl(container,{roster,signal,toast,travel,project,clearInput}) {
    let storage, saved, canImport=false;
    try {
        storage=window.localStorage;
        saved=readSchoolDay(storage,storage.getItem(modeKey)==='sandbox' ? 'sandbox' : 'demo');
        canImport=!!storage.getItem(FREE_SANDBOX_STORAGE_KEY);
    } catch { /* The in-memory demo also runs with site storage disabled. */ }
    let world=saved || demoDay(roster);
    let elapsed=0, warning=false, candidate='', nearTime=0, actors=[];
    const panel=createDayPanel(container,{onAction,signal});
    container.addEventListener('click',clearInput,{signal});
    window.addEventListener('storage',e=>{
        if (e.key===FREE_SANDBOX_STORAGE_KEY) {
            canImport=!!e.newValue;
            refresh();
        }
    },{signal});

    function write() {
        try {
            if (!saveSchoolDay(storage,world)) throw new Error();
            storage.setItem(modeKey,world.source);
            warning=false;
        } catch {
            if (!warning) toast('探索进度未能保存，本次仍可继续游玩');
            warning=true;
        }
    }
    function refresh() {
        panel.update(daySnapshot(world,canImport,actors));
    }
    function commit() {
        actors=project(world);
        refresh();
        write();
    }
    function dayChanged(next) {
        world=next;
        elapsed=0;
        // A source change only takes effect after the requested view loads.
        commit();
    }
    async function onAction(action,id) {
        clearInput();
        if (action==='visit') {
            const person=world.people.find(p=>p.id===id);
            if (person && !person.trip) await travel(person.locationId,id);
            return;
        }
        if (['demo','import','tomorrow'].includes(action)) {
            let next;
            if (action==='import') {
                const state=readFreeSandboxSave(storage);
                if (!state) return toast('当前没有可读取的自由沙盒存档');
                next=copyDay(state);
            } else if (action==='demo') next=readSchoolDay(storage,'demo') || demoDay(roster);
            else next=nextSchoolDay(world,roster);
            if (!getExplorePlace(next.playerId)) {
                toast('该地点尚未接通，副本从正门开始。其他人物保留原日程。');
                enterPlace(next,'toschool');
            }
            await travel(next.playerId,null,()=>dayChanged(next));
            return;
        }
        let message;
        if (action==='pause' || action==='advance') {
            if (world.minute===closing) return '今天已结束，请选择次日';
            if (action==='pause') world.paused=!world.paused;
            else advanceSchool(world,id);
            elapsed=0;
        } else message=schoolAction(world,action,id);
        commit();
        return message;
    }

    function arrive(sceneId,pose,charge=false) {
        const location=playerPlace(sceneId,pose);
        const previous=world.minute;
        if (location) enterPlace(world,location,charge);
        candidate='';
        nearTime=0;
        commit();
        if (world.minute>previous) toast('移动用时 '+(world.minute-previous)+' 分钟');
    }
    function update(dt,sceneId,pose,blocked) {
        if (blocked || container.hidden || panel.isOpen()) return;
        if (sceneId==='campus' && !pose.fly) {
            // Only confirm a new area after crossing its edge. The avenue
            // and bridge have no facilities or arrivals of their own.
            const location=playerPlace(sceneId,pose);
            if (candidate!==location) {candidate=location;nearTime=0;}
            if (location && location!==world.playerId && (nearTime+=dt)>.65) arrive(sceneId,pose);
        }
        if (world.paused) return;
        elapsed+=dt;
        if (elapsed<secondsPerMinute) return;
        const minutes=Math.floor(elapsed/secondsPerMinute);
        elapsed%=secondsPerMinute;
        if (!pose.fly) rememberProducer(world,actors.filter(a=>a.ready && Math.abs(a.y+1.55-pose.y)<1.5 &&
            Math.hypot(a.x-pose.x,a.z-pose.z)<5).map(a=>a.id));
        advanceSchool(world,minutes);
        commit();
        if (world.minute===closing) toast('今天的日程结束了，按 T 可以进入次日');
    }
    return {
        arrive,update,refresh,readWorld:()=>world,open:panel.isOpen,close:panel.close,
        toggle() { clearInput(); refresh(); panel.toggle(); },
        setActive(enabled) {
            container.hidden=!enabled;
            if (!enabled) { panel.close(); actors=[]; }
        },
    };
}

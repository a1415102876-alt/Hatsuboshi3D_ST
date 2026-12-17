import * as THREE from 'three';
import { GakumasSceneStage } from './gakumas-scene.js';
import { buildWalkSpace, createWalkSpace } from './scene-collision.js';
import { chooseEntry, inTalkRange, planApproach, seatClearance, seated } from './exploration-visit-approach.js';
import { createVisitRoutine } from './exploration-visit-routine.js';
import { courtyardLayout, courtyardScene } from './exploration-courtyard.js';
import { loadVisitActor } from './exploration-visit-actor.js';
import { createVisitRenderer } from './exploration-visit-render.js';
import { applyReadyBeat, queueVisitBeat } from './exploration-visit-motion.js';
import { dialogueGaze, gazePoint, idleYaw, wrapAngle as wrap } from './exploration-visit-gaze.js';
import { greeting } from './exploration-visit.js';

const classroom = 'env_3d_adv_classroom-00-00-noon';
const pose = (x,z,yaw=0) => ({x,z,yaw,speed:0,mode:'idle'});
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const angle = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const damp = THREE.MathUtils.damp;
const clamp = THREE.MathUtils.clamp;
const pointAt = (from,a,r) => pose(from.x+Math.sin(a)*r,from.z+Math.cos(a)*r);
const chairAngle = .05;
const classroomSeat = pointAt(pose(-1.02,-1.497),-Math.PI+chairAngle,0.28);
classroomSeat.yaw = -Math.PI+chairAngle;

function arrangeChair(root) {
    // The spare folding chair by the wall is a separate mesh. Move it before
    // projecting the colliders so its former location also becomes walkable.
    let spare;
    root.traverse(o => {
        if (o.isMesh && o.name.startsWith('Geo_chair_02') && Math.abs(o.position.x+2.927)<0.01) spare=o;
    });
    if (!spare) throw new Error('没有找到教室里的折椅');
    spare.position.set(-1.02,0,-1.48);
    spare.rotation.set(0,Math.PI/2+chairAngle,0);
}

export async function loadRoom(canvas, progress, arrived, notify=()=>{}, onNearby=()=>{}, onAside=()=>{}, options={}) {
    const outside=options.location==='courtyard';
    const sceneId=outside ? courtyardScene : classroom;
    const view = createVisitRenderer(canvas);
    const { scene, camera } = view;
    const stage = new GakumasSceneStage({scene});
    const [library,local,catalog] = await Promise.all(['./library.json','/api/local-library','./scene-colliders.json']
        .map(url => fetch(url).then(r => r.ok && r.json())));
    const base = local?.enabled ? '/library/file' : library.r2.baseUrl;
    await stage.load(base+'/scenes/'+sceneId+'/scene.json');
    view.postPass.apply(stage.post);
    const shapes=catalog.scenes[sceneId];
    const layout=outside ? courtyardLayout(shapes) : null;
    if (!outside) arrangeChair(stage.gltf.scene);
    const walk = outside
        ? (await import('./exploration-courtyard-space.js')).buildCourtyardSpace(stage.gltf.scene,shapes)
        : buildWalkSpace(stage.gltf.scene,sceneId,shapes);
    const space = createWalkSpace(walk.bodies,.28);
    progress('正在准备琴音和美铃…');
    const [kotone,misuzu] = await Promise.all(['fktn','hmsz'].map((id,i) =>
        loadVisitActor(stage,camera,library,id,{runtime:view.actors[i]})));
    const spawn={...pose(-2.78,-4.5),...layout?.player,y:1.51};
    const seat=layout?.seat || classroomSeat;
    const player = {...spawn};
    const k = {...pose(0,0),...seat}, m = pose(0,0);
    const routine=createVisitRoutine({walk,space,player,k,m,seat,layout,
        standDuration:kotone.standDuration,lookDuration:kotone.lookDuration});
    const keys = new Set();
    let phase, elapsed, affinity, yaw, pitch, follow, last, drag, route, target;
    let talking = '', face = '', speaker, gaze, entryPlan, replanAt, activeLine;
    let contact = null, aside = null;
    const actors = {fktn:kotone,hmsz:misuzu};
    const sight = new THREE.Vector3();
    const bubble = new THREE.Vector3();
    function transition(name) { phase=name; elapsed=0; }
    function nearby() {
        return phase==='explore' ? routine.audience() : null;
    }
    function nearest() {
        const audience=nearby();
        if (audience==='fktn' || !misuzu.root.visible) return k;
        return audience==='hmsz' || distance(m,player)<distance(k,player) ? m : k;
    }
    function updateContact() {
        const next = nearby();
        if (contact===next) return;
        contact=next;
        onNearby(contact);
    }
    function clearBeats() {
        activeLine = k.performance = m.performance = null;
        k.pendingPerformance = m.pendingPerformance = null;
        talking = face = '';
    }
    function reset() {
        transition('setup');
        routine.reset();
        if (aside) onAside(null);
        aside=null;
        updateContact();
        keys.clear();
        Object.assign(player,spawn);
        Object.assign(k,seat,{speed:0,mode:'phone',reset:true});
        k.lookAt = null;
        Object.assign(m,pose(0,0),layout?.misuzu,{lookAt:null,reset:true});
        misuzu.root.visible = outside;
        entryPlan = null;
        speaker = k;
        clearBeats();
        gaze = dialogueGaze(null,{phase:'setup'});
        follow = true;
        aim(0,true);
    }
    function enter(value) {
        affinity = value;
        if (outside) return;
        transition('phone');
        follow = true;
        aim(0,true);
    }
    function prepare(lines) {
        for (const line of lines) {
            const sitting=phase==='chat' ? seated(k) : greeting(affinity)==='seated';
            actors[line.id]?.motions.prepare(line,line.id==='fktn' && sitting);
        }
    }
    function setState(value) {
        if (value.phase==='explore') {
            if (phase==='explore') return;
            const opening=phase==='setup';
            transition('explore');
            if (opening) aim(0,true);
            follow = false;
            keys.clear();
            clearBeats();
            routine.begin(value.together);
            updateContact();
            return;
        }
        if (phase==='explore') {
            speaker = nearest();
            routine.engage(value.audience);
            if (aside) onAside(null);
            aside=null;
            clearBeats();
            transition('chat');
            updateContact();
            keys.clear();
            follow = true;
            gaze = null;
        }
        gaze = dialogueGaze(gaze,value);
        // A prefetch notification and TTS callbacks can arrive on the same
        // line. Only advancing the script starts a new body animation.
        const line = value.phase==='line' ? value.line : null;
        if (line !== activeLine) {
            activeLine = line;
            queueVisitBeat(k,kotone.motions,line?.id==='fktn' ? line : null);
            queueVisitBeat(m,misuzu.motions,line?.id==='hmsz' ? line : null);
            if (actors[line?.id]) speaker = line.id==='hmsz' ? m : k;
        }
        if (value.phase === 'entering' && phase!=='door' && !misuzu.root.visible) {
            k.performance = m.performance = null;
            transition('door');
            entryPlan = chooseEntry(walk,space,player,k);
            target = {...player};
            follow = true;
        }
    }
    function introduce() {
        if (distance(target,player)>.02) {
            entryPlan = chooseEntry(walk,space,player,k);
            target = {...player};
        }
        if (!entryPlan) {
            notify('门边被挡住了，往旁边走几步吧。');
            return;
        }
        const {entry}=entryPlan;
        route = entryPlan.route;
        Object.assign(m, entry, {speed:0,mode:'walk',reset:true,yaw:angle(entry,route[0] || player)});
        misuzu.root.visible = true;
        speaker = m;
        replanAt = .25;
        transition('joining');
    }
    function finish() {
        transition('chat');
        arrived();
    }
    function advance(who,dt) {
        // Only proximity can complete the approach. A stale path, blocked
        // aisle or a long walk must never start a conversation from afar.
        const near = inTalkRange(walk,who,player);
        if (near && (!route.length || distance(who,player)<.8)) {
            who.speed=0;
            who.mode='idle';
            return finish();
        }
        if (elapsed>=replanAt && (distance(player,target)>.36 || !route.length)) {
            route = planApproach(walk,space,who,player,who===m?k:null);
            target = {...player};
            replanAt = elapsed + (route.length ? .25 : .8);
            notify(route.length ? '' : '过道被挡住了，靠近一点吧。');
        }
        const point = route[0];
        if (!point) {
            who.speed=0;
            who.mode='idle';
            return;
        }
        const turn = wrap(angle(who,point)-who.yaw);
        who.yaw += clamp(turn,-dt*6,dt*6);
        const run = who === k && greeting(affinity) === 'run';
        const left = distance(who,point);
        const pace = Math.min(run ? 1.95 : 1.05, route.length===1 ? Math.max(.4,left*5) : 2);
        who.speed = Math.abs(turn)>.55 ? 0 : damp(who.speed,pace,12,dt);
        const t = Math.min(1,who.speed * dt / Math.max(left,.0001));
        who.x += (point.x-who.x)*t;
        who.z += (point.z-who.z)*t;
        who.mode=run ? 'run':'walk';
        if (distance(point,who)<.015) route.shift();
    }
    function act(dt) {
        elapsed+=dt;
        if (phase==='phone' && elapsed>=1.2) {
            k.mode='look';
            transition('notice');
        } else if (phase==='notice' && elapsed>=1.15) {
            if (greeting(affinity)==='seated') {
                k.mode='sit';
                finish();
            } else {
                k.mode='stand';
                transition('rise');
            }
        } else if (phase==='rise' && elapsed>=kotone.standDuration) {
            // Step away from the seat along its approach direction.
            const front = pointAt(seat,seat.yaw,seatClearance);
            beginApproachFromChair(front);
        } else if (phase==='welcoming') advance(k,dt);
        else if (phase==='door' && elapsed>.65) introduce();
        else if (phase==='joining') advance(m,dt);

        if (phase==='explore' || phase==='chat') {
            const line=routine.tick(dt);
            if (aside?.id!==line?.id) {
                if (aside) {
                    const p=aside.id==='fktn' ? k : m;
                    p.pendingPerformance=p.performance=null;
                    onAside(null);
                }
                if (line) {
                    const p=line.id==='fktn' ? k : m;
                    queueVisitBeat(p,actors[line.id].motions,{...line,cue:p===k?'ask':'yes'});
                }
            }
            aside=line;
        }
        for (const [actor,p,id,other] of [[kotone,k,'fktn',misuzu.root.visible ? m : null],[misuzu,m,'hmsz',k]]) {
            if (!actor.root.visible) continue;
            applyReadyBeat(p);
            if (outside && phase==='setup') {
                p.lookAt=p===m ? {...k,y:1} : null;
                p.talking=false;
                p.face='neutral';
            } else if (routine.active(p)) {
                p.talking = aside?.id===id;
                p.face = p.talking || (p.lookAt===player && id==='fktn' && affinity>=100) ? 'happy' : 'neutral';
            } else {
                const partner = other && !routine.active(other) ? other : null;
                p.lookAt = p.mode==='phone' ? null : phase==='door' && entryPlan ? {...entryPlan.entry,y:1.35}
                    : gazePoint(gaze[id],p,player,partner);
                if (p.mode==='idle') p.yaw = idleYaw(p,player,phase==='chat' ? partner : null,dt);
                p.talking = talking===id;
                p.face = p.talking ? face : id==='fktn' && affinity>=100 && phase!=='setup' && phase!=='phone' ? 'happy':'neutral';
            }
            actor.update(dt,p);
            p.reset = false;
        }
    }
    function beginApproachFromChair(front) {
        route = [front,...planApproach(walk,space,front,player)];
        target = {...player};
        replanAt = .35;
        transition('welcoming');
    }
    function aim(dt,instant=false,single=false) {
        if (instant) view.cut();
        const setup = phase==='setup';
        const mobile = canvas.clientWidth<=720 && camera.aspect<1;
        const eye = setup ? (outside ? pose(16.56,5.69) : pose(-2.13,-3.12)) : player;
        const a=distance(eye,k), b=distance(eye,m);
        // When the player has walked past Kotone, framing both actors at
        // once would aim at the empty space between them and zoom far out.
        const span=misuzu.root.visible ? wrap(angle(eye,m)-angle(eye,k)) : 0;
        const together = phase==='explore' || (!routine.active(k) && !routine.active(m));
        const two = !single && misuzu.root.visible && together && Math.abs(span)<1.6 && Math.max(a,b)<(outside?5:3.6);
        const focus = !two && misuzu.root.visible ? speaker : k;
        const dist = Math.max(.55,two ? Math.min(a,b) : distance(eye,focus));
        const low = seated(focus);
        const height = setup ? (outside ? 1.48 : 1.11) : player.y;
        const standing = Math.max(1.13,1.70-.38*dist);
        const center = setup && outside ? 1.11 : low ? (two? .94:.8) : phase==='rise' ? .95 : standing;
        let fov = setup ? (outside ? 57 : mobile ? 52 : 40) : clamp(52-4*dist,39,53);
        if (mobile && !setup) fov=Math.max(fov,55);
        if (two) {
            fov = Math.max(fov,2*Math.atan(Math.tan(Math.min(1.25,Math.abs(span)/2+.21))/camera.aspect)*180/Math.PI);
        }
        const offset=outside ? clamp(.26*camera.aspect,.31,.46) : .22;
        const ty = Math.PI-angle(eye,focus)-(two ? span/2 : 0) - (setup && !mobile ? offset : 0);
        const tp = Math.atan2(center-height,dist) - (mobile && (two || setup) ? (setup && outside ? .32 : .12) : 0);
        const w=instant?1:1-Math.exp(-dt*5);
        if (follow) {
            yaw = instant ? ty : yaw + wrap(ty-yaw)*w;
            pitch = instant ? tp : pitch + (tp-pitch)*w;
        }
        camera.fov += ((phase==='explore' ? 62 : Math.min(105,fov))-camera.fov)*w;
        camera.updateProjectionMatrix();
        camera.position.set(eye.x,height,eye.z);
        sight.set(Math.sin(yaw),Math.tan(pitch),-Math.cos(yaw)).add(camera.position);
        stage.root.localToWorld(camera.position);
        camera.lookAt(stage.root.localToWorld(sight));
    }
    function focus(id) {
        follow=true;
        if (phase==='explore') {
            speaker=id==='fktn' ? k : id==='hmsz' ? m : nearest();
            aim(0,true,!!id);
            follow=false;
        }
    }
    function move(forward,side) {
        if (phase==='setup') return;
        const [x,z]=walk.move(player.x,player.z,forward*Math.sin(yaw)+side*Math.cos(yaw),-forward*Math.cos(yaw)+side*Math.sin(yaw));
        if (distance({x,z},k)<.7 || (misuzu.root.visible && distance({x,z},m)<.7) || routine.blocksPlayer({x,z})) return;
        Object.assign(player,{x,z});
    }
    function frame(now) {
        const dt=Math.min(.075, (now-(last || now-16))/1000);
        last=now;
        const forward=keys.has('KeyW')-keys.has('KeyS');
        const right=keys.has('KeyD')-keys.has('KeyA');
        if (forward || right) {
            const sprint=outside && phase==='explore' && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
            const step=(sprint ? 4.6 : 2.2)*dt/Math.hypot(forward,right);
            move(forward*step,right*step);
        }
        act(dt);
        if (phase==='explore') updateContact();
        aim(dt);
        if (outside && phase==='explore' && options.onGuide) {
            for (const p of [k,m]) {
                options.onGuide(p===k?'fktn':'hmsz',distance(player,p),wrap(Math.PI-angle(player,p)-yaw));
            }
        }
        view.draw();
        if (aside) {
            actors[aside.id].head.getWorldPosition(bubble);
            bubble.y+=.22;
            bubble.project(camera);
            const visible=Math.abs(bubble.x)<1 && Math.abs(bubble.y)<1 && Math.abs(bubble.z)<1
                && distance(player,aside.id==='fktn'?k:m)<4.5;
            onAside(visible ? aside : null,(1+bubble.x)*50,(1-bubble.y)*50);
        }
        requestAnimationFrame(frame);
    }
    canvas.onpointerdown=e=>{
        if (phase==='setup') return;
        canvas.setPointerCapture(e.pointerId);
        drag=[e.clientX,e.clientY];
        document.activeElement?.blur();
    };
    canvas.onpointermove=e=>{
        if (!drag) return;
        follow=false;
        yaw+=(e.clientX-drag[0])*.004;
        pitch=clamp(pitch-(e.clientY-drag[1])*.004,-1.32,1.32);
        drag=[e.clientX,e.clientY];
    };
    canvas.onlostpointercapture=()=>{drag=null;};
    canvas.onwheel=e=>move(-Math.sign(e.deltaY)*.18,0);
    window.addEventListener('keydown',e=>{
        if (e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,select,textarea')||document.querySelector('dialog[open]')) return;
        if (e.code==='KeyF' && !e.repeat) focus();
        keys.add(e.code);
    });
    window.addEventListener('keyup',e=>keys.delete(e.code));
    window.addEventListener('blur',()=>keys.clear());
    window.addEventListener('resize',view.resize);
    view.resize();
    reset();
    requestAnimationFrame(frame);
    return {reset, enter, prepare, setState, focus, nearby, activity:routine.activity,
        speak(id,expression){talking=id;face=expression;}};
}

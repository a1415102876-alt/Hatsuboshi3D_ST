import * as THREE from 'three';
import { LivePortraitRuntime } from './live-portrait.js';
import { GAKUMAS_LOOK } from './gakumas-look.js';
import { loadVisitActor } from './exploration-visit-actor.js';
import { createCampusResidents, besideIdol } from './exploration-campus-residents.js';
import { createCampusShadows } from './exploration-campus-shadows.js';
import { campusTextures, createUploadQueue, streamResidents } from './exploration-campus-assets.js';
import { arrivalIdol } from './exploration-campus-routes.js';
import { createRoomResidents } from './exploration-room-residents.js';
import { phonePropForIdol } from './stage-props.js';
import { courtyardScene } from './exploration-courtyard.js';

const common = 'motions/cmmn-body/mot_all_chr_cmmn_';
const story = 'motions/story-all-20261010/body/mot_all_chr_';
const waves = {hski:'b',hume:'b',ssmk:'b',ttmr:'d',jsna:'c',atbm:'c',shro:'d',kllj:'d',krnh:'c'};

function assetsFor(idol,{base,manifest},lesson,zone) {
    const id = idol.id;
    const folder = base+'/'+idol.pack+'/';
    const files = manifest.status.packs[idol.pack].files;
    const textures = files.filter(p=>p.startsWith('Texture2D/') && p.endsWith('.png'))
        .map(path=>({name:path.split('/').pop(),url:folder+path}));
    const idle = 'mot_all_chr_'+id+'_idle-001_in';
    const dedicated = 'motions/'+id+'-dedicated-body/body/'+idle+'/'+idle+'_b.vmd';
    const personal = story+id+'_idle-001_in_b.vmd';
    const rest = manifest.assets[personal] ? personal : manifest.assets[dedicated] ? dedicated : story+'hmsz_idle-001_in_b.vmd';
    const prefix = base+'/';
    const walking = {textures,walk:prefix+common+'walk-001_lp_b.vmd',
        idle:prefix+rest,wave:prefix+story+'cmmn_bye-'+(waves[id] || 'a')+'-001_in_b.vmd'};
    // Only load the motions used by this actor's available activities.
    if (lesson) walking.lesson = prefix+lesson.motion;
    else if (zone==='ground') walking.run = prefix+story+'cmmn_running-007_lp_b.vmd';
    else if (zone==='courtyard') {
        walking.stand = prefix+common+'standup-001_in_b.vmd';
        if (phonePropForIdol(id)) walking.reading = [prefix+common+'sit-001_in_b.vmd',
            prefix+story+'cmmn_phonetalk-001_lp_b.vmd',prefix+story+'cmmn_phoneon-002_in_b.vmd'];
    }
    return {base:folder,walking};
}

// Only test the short segment between eye positions. The campus is static,
// so reject distant geometry with precomputed world bounds before raycasting.
function sightTest(root,camera) {
    const solids = [];
    root.updateMatrixWorld(true);
    root.traverseVisible(mesh=>{
        if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material?.transparent || mesh.name==='gakumas-scene-sky') return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        solids.push({mesh,box});
    });
    const ray = new THREE.Raycaster();
    const point = new THREE.Vector3(), ndc = new THREE.Vector3(), bounds = new THREE.Box3();
    return (a,player) => {
        point.set(a.x,a.y+1.42,a.z);
        ndc.copy(point).project(camera);
        if (Math.abs(ndc.x)>.98 || Math.abs(ndc.y)>.97 || ndc.z>1 || ndc.z<0) return false;
        ray.ray.origin.set(player.x,player.y,player.z);
        bounds.makeEmpty().expandByPoint(point).expandByPoint(ray.ray.origin);
        ray.ray.direction.copy(point).sub(ray.ray.origin);
        ray.far = ray.ray.direction.length()-.12;
        ray.ray.direction.normalize();
        ray.near = .06;
        for (const {mesh,box} of solids) {
            if (box.intersectsBox(bounds) && ray.ray.intersectsBox(box) && ray.intersectObject(mesh,false).length) return false;
        }
        return true;
    };
}

// Prepare the first character while the campus loads. Its first real render
// then compiles the shared character shaders in the initial scene draw.
export function prepareCampusCast({scene,camera,output,resources,view,lesson,initial,sceneId}) {
    const stage = {root:scene,scene};
    const keyLight = new THREE.DirectionalLight(GAKUMAS_LOOK.keyColor,GAKUMAS_LOOK.key);
    const rimLight = new THREE.DirectionalLight(0xffffff,1);
    const uploads = createUploadQueue(output.renderer);
    let disposed = false;
    async function prepare(id,zone,current) {
        const runtime = new LivePortraitRuntime(null,{textureMaxDimension:768});
        runtime.gakumasPasses.characterShadow = false;
        runtime.outline.thickness = .0022;
        Object.assign(runtime,{keyLight,rimLight});
        let actor;
        try {
            const idol = resources.library.idols.find(item=>item.id===id);
            const assets = assetsFor(idol,resources,lesson,zone);
            assets.walking.images = campusTextures(runtime.textureMaxDimension);
            actor = await loadVisitActor(stage,camera,resources.library,id,{runtime,...assets});
            actor.root.visible = false;
            const wanted = ()=>!disposed && current();
            if (!wanted() || !await uploads.upload(actor.root,wanted)) return actor.dispose();
            return {actor,runtime};
        } catch (error) {
            if (actor) actor.dispose();
            else if (runtime.keyLight) runtime.dispose();
            throw error;
        }
    }
    const first = sceneId==='campus' ? initial.find(a=>a.id===arrivalIdol(view)) : initial[0];
    let prefetched, pending;
    if (first) {
        pending = prepare(first.id,first.zone,()=>true).then(result=>{
            if (disposed) result?.actor.dispose();
            else prefetched = result;
        },()=>{}); // The ordinary loader below retries failed prefetches.
    }
    function take(a) {
        if (a.id!==first?.id || a.zone!==(first.zone || 'lesson') || !prefetched) return;
        const result = prefetched;
        prefetched = null;
        return result;
    }
    async function load(a) {
        if (a.id===first?.id) await pending;
        return take(a) || (!disposed && !a.departed && prepare(a.id,a.zone,()=>!a.departed && a.range<=80));
    }
    function dispose() {
        disposed = true;
        uploads.dispose();
        prefetched?.actor.dispose();
        prefetched = null;
    }
    return {stage,take,load,dispose};
}

export function createCampusCrowd({campus,space,scene,camera,output,resources,notify,bubble,cast,lesson,colliders,sceneId,via,readWorld}) {
    const {library} = resources;
    const indoor = sceneId!=='campus';
    const state = {get relations(){return readWorld().relations;}};
    const residents = indoor ? createRoomResidents({sceneId,space,roster:library.idols,lesson,via}) :
        createCampusResidents(space,library.idols,Math.random,{benches:colliders[courtyardScene],dynamic:true,state});
    if (!residents) return null;
    const {actors,tick,clearStep} = residents;
    const canSee = indoor ? null : sightTest(campus.root,camera);
    const layer = new THREE.Scene();
    layer.name = 'campus-idols';
    // Visit actors already map local positions to world space. A lesson
    // stage can have a non-identity rototranslation unlike the campus root.
    const world = indoor ? {root:scene,zones:{lesson:campus}} : campus;
    const shadows = createCampusShadows(world);
    world.root.add(layer);
    const casters = [];
    const cameraPoint = new THREE.Vector3(), ball = new THREE.Sphere();
    const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
    const visible = [];
    let disposed = false, time = 0, activeLine = null, compiled = false;
    const label = bubble.querySelector('strong'), text = bubble.querySelector('span');
    cast.stage.root = campus.root;
    const outline = {
        enabled:true,
        renderOutline(_scene,camera) { output.outlineEffect.renderOutline(layer,camera); },
    };

    function release(a) {
        a.ready = false;
        a.actor?.dispose();
        a.actor = a.runtime = null;
    }
    let owner;
    function sync(rows,player) {
        const next=readWorld();
        const cleanup=removed=>{
            for (const a of removed) {
                a.departed=true;
                release(a);
            }
        };
        if (owner && owner!==next) cleanup(residents.sync([],player));
        owner=next;
        const before=actors.length;
        const removed=residents.sync(rows,player);
        cleanup(removed);
        return !!removed.length || before!==actors.length;
    }
    async function load(a) {
        a.loading = true;
        try {
            const result = cast.take(a) || await cast.load(a);
            if (!result) return;
            const {actor,runtime} = result;
            if (disposed || a.departed || a.range>80) return actor.dispose();
            runtime.stageScene = world.zones[a.zone];
            Object.assign(a,{actor,runtime,ready:true,debt:0});
        } catch (error) {
            if (!disposed && !a.departed) {
                console.warn('校园角色加载失败',a.id,error);
                if (!a.retry) notify(a.name+'暂时无法加载，稍后重试');
                a.retry = time+18;
            }
        } finally {
            a.loading = false;
        }
    }

    function present(line) {
        const speaker = line && actors.find(a=>a.id===line.id);
        if (!speaker?.actor?.root.visible) {
            bubble.hidden = true;
            activeLine = null;
            return;
        }
        if (activeLine!==line) {
            activeLine = line;
            label.textContent = speaker.name;
            text.textContent = line.text;
            bubble.hidden = false;
        }
        const {x,y,z} = speaker;
        cameraPoint.set(x,y+1.91,z).project(camera);
        const w = window.innerWidth, h = window.innerHeight;
        const half = bubble.offsetWidth/2+12;
        const cx = THREE.MathUtils.clamp((cameraPoint.x+1)*w/2,half,w-half);
        const cy = THREE.MathUtils.clamp((1-cameraPoint.y)*h/2,76+bubble.offsetHeight,h-135);
        bubble.style.transform = 'translate('+Math.round(cx)+'px,'+Math.round(cy)+'px) translate(-50%,-100%)';
    }

    function update(dt,player,allowGreeting) {
        time += dt;
        frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
        for (const a of actors) a.range = Math.hypot(a.x-player.x,a.z-player.z,a.y+1.5-player.y);
        const sorted = [...actors].sort((a,b)=>a.range-b.range);
        streamResidents(sorted,time,load,release);
        const line = tick(dt,player,canSee,allowGreeting);
        visible.length = 0;
        casters.length = 0;
        let motion = 0;
        for (const a of sorted) {
            if (!a.ready) continue;
            const {actor,runtime,range} = a;
            const reset = !actor.root.visible;
            ball.center.set(a.x,a.y+.85,a.z);
            if (indoor) campus.root.localToWorld(ball.center);
            // Keep a nearby caster while its shadow still crosses the frame.
            ball.radius = range<30 ? 2.15 : 1.25;
            actor.root.visible = range<48 && frustum.intersectsSphere(ball);
            if (!actor.root.visible) {
                if (actor.root.parent) actor.root.removeFromParent();
                continue;
            }
            if (!actor.root.parent) layer.add(actor.root);
            visible.push(runtime);
            a.debt += dt;
            if (reset || range<13 || a.debt >= (range<26 ? 1/24 : 1/12)) {
                a.reset = reset;
                a.background = range>=13;
                a.performance = a.practicing ? actor.lesson : a.waving ? actor.greeting : null;
                actor.update(Math.min(a.debt,.1),a);
                a.debt = 0;
            }
            if (range<30) casters.push(a);
            if (range<15 && output.postPass.modules.taa) motion = Math.max(motion,runtime.taaMotionHint());
        }
        shadows.update(output.renderer,camera,casters);
        for (const runtime of visible) runtime.updateGakumasUniforms();
        output.postPass.setMotionHint(motion);
        present(line);
        const nearby = sorted.filter(a=>a.range<24 && (!a.retry || a.ready || a.loading));
        const ready = nearby.filter(a=>a.ready).length;
        if (ready<nearby.length) return '附近角色 '+ready+' / '+nearby.length;
        const trainee = lesson && actors.find(a=>a.training && a.ready);
        if (trainee) return trainee.name+' · '+trainee.activity;
        return '';
    }

    function draw(separateCast = false) {
        // Compile under the actual HDR target while the entrance is loading.
        // Otherwise a distant zone's first visible material can stall a jump.
        if (!compiled) {
            output.renderer.compile(world.root,camera);
            compiled = true;
        }
        if (!visible.length) return output.renderer.render(scene,camera);
        if (!separateCast) return drawCast(scene);
        layer.visible = false;
        try { output.renderer.render(scene,camera); }
        finally { layer.visible = true; }
    }

    function drawCast(target = layer) {
        const [host,...guests] = visible;
        host.activeMergedGuests = guests.map(guest=>({guest}));
        try {
            return host.withMergedGuestCover(()=>host.hairCoverStage.renderFrame(
                output.renderer,outline,target,camera,host.gakumasPasses.hairCover));
        } finally {
            host.activeMergedGuests = null;
        }
    }
    function dispose() {
        disposed = true;
        cast.dispose();
        for (const a of actors) release(a);
        layer.removeFromParent();
        shadows.dispose();
        output.postPass.setMotionHint(0);
        bubble.hidden = true;
    }
    return {actors,update,draw,dispose,clearStep,sync,visit:a=>besideIdol(space,a,actors),
        get foreground() { return visible.length ? drawCast : null; }};
}

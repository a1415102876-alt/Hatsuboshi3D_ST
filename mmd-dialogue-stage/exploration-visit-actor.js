import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { configureGlbAnimationTarget } from './live-portrait-model.js';
import { collectSceneTextures, downscaleTextureSources, shareDuplicateTextureSources } from './portrait-texture-budget.js';
import { actorStencilState } from './gakumas-passes.js?v=20261212-eye-highlight-v1';
import { composeSeatedBodyTracks } from './seated-posture.js';
import { wrapAngle } from './exploration-visit-gaze.js';
import { createKotonePhoneGrip, curlGripFingers } from './exploration-visit-phone.js';
import { createVisitPerformances, selectVisitMotion, visitMotionCatalog } from './exploration-visit-motion.js';

const { clamp, damp, smoothstep, lerp } = THREE.MathUtils;
const lookDuration = 1.10;
const standDuration = 1.38;
const reverseMode = { stand: 'sitDown', sitDown: 'stand', look: 'takePhone', takePhone: 'look' };
const common = './motions/cmmn-body/mot_all_chr_cmmn_';
const story = './motions/story-all-20261010/body/mot_all_chr_cmmn_';

function contactShadow() {
    const pixels = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 4096; ++i) {
        const radius = Math.hypot(i % 64 - 31.5, Math.floor(i / 64) - 31.5) / 32;
        pixels.set([255, 255, 255, Math.max(0, 1 - radius) * 110], i * 4);
    }
    const map = new THREE.DataTexture(pixels, 64, 64);
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.95),
        new THREE.MeshBasicMaterial({ color: 0x201315, map, transparent: true, depthWrite: false }));
    shadow.position.y = 0.004;
    shadow.material.userData.outlineParameters = {visible:false};
    shadow.rotation.x = -Math.PI / 2;
    return shadow;
}

function characterTextures(base, id, modelKey) {
    const suffixes = ['eye_def', 'eye_sdw', 'fce_def', 'fce_sdw', 'hir_def', 'hir_hhl', 'hir_sdw',
        'hirco_def', 'hirco_sdw', 'rmp', 'bdy_def', 'bdy_rma', 'bdy_sdw'];
    if (id === 'fktn') suffixes.push('bdyco_def', 'bdyco_sdw');
    const costume = modelKey.endsWith('-casl') ? modelKey + '-0000' : modelKey;
    return suffixes.map(suffix => {
        const name = 't_chr_' + (suffix.startsWith('bdy') ? costume : id + '-base-0000') + '_' + suffix + '.png';
        return { name, url: base + 'Texture2D/' + name };
    });
}

// The preview shares the room's renderer. Keep metre-scale GLB bindings and
// packed Unity vertex colours consistent with exploration-idol.js.
function bindActor(runtime, model, camera, stage, id, modelKey) {
    const skins = [];
    model.traverse(child => {
        if (!child.isMesh) return;
        if (child.isSkinnedMesh) {
            child.frustumCulled = false;
            skins.push(child);
        }
        const packed = child.geometry.getAttribute('_gakumas_vertex_color') || child.geometry.getAttribute('color');
        if (packed?.itemSize === 4) {
            child.geometry.setAttribute('gakumasVertexColor', packed);
            child.geometry.userData.gakumasPackedVertexColor = true;
        }
        for (const material of [child.material].flat()) {
            material.vertexColors = false;
            material.name = material.name.replace(/\s*\[(?:HairPortFallback|GLB)\]/g, '').trim();
            if (material.map) material.userData.gakumasEmbeddedBaseMap = material.map;
        }
    });
    const { animationTarget } = configureGlbAnimationTarget(model, skins);
    Object.assign(runtime, {
        model, modelKey, modelFormat: 'glb', idolId: id, camera, stageScene: stage, scene: stage.scene,
        animationTarget, animationMixer: new THREE.AnimationMixer(model),
        gakumasHeadBone: model.getObjectByName('Head'),
    });
    runtime.captureRestPose(model);
    runtime.attention.bind(model);
    runtime.secondaryMotion.worldScale = 1;
    return skins.filter(skin => skin.morphTargetDictionary?.['b_eye.eye_001'] != null);
}

async function loadBody(runtime) {
    const load = path => runtime.loadMotionClip(new MMDLoader(), path + '_b.vmd', runtime.animationTarget);
    const [sit, stand, read, draw, walk, run, idle] = await Promise.all([
        load(common + 'sit-001_in'), load(common + 'standup-001_in'),
        load(story + 'phonetalk-001_lp'), load(story + 'phoneon-002_in'),
        load(common + 'walk-001_lp'), load(story + 'running-007_lp'),
        load('./motions/story-all-20261010/body/mot_all_chr_' + runtime.idolId + '_idle-001_in'),
    ]);
    const clips = { ...phoneClips(runtime.idolId,sit,read,draw), stand, idle, walk, run };
    return {actions:makeActions(runtime,clips),sit};
}

function phoneClips(id,sit,read,draw) {
    const seated = clip => new THREE.AnimationClip(clip.name, clip.duration,
        composeSeatedBodyTracks(clip.tracks, sit.tracks, clip.duration));
    const clips = {phone:seated(read),stow:seated(draw)};
    if (id === 'fktn') {
        curlGripFingers(clips.phone);
        curlGripFingers(clips.stow);
    }
    return clips;
}

function makeActions(runtime,clips) {
    const actions = {};
    for (const [name, clip] of Object.entries(clips)) {
        // These exports are sampled at 30 Hz. The MMD interpolator
        // holds adjacent samples for a frame, which stutters at jogging speed.
        for (const track of clip.tracks) track.setInterpolation(THREE.InterpolateLinear);
        const action = runtime.animationMixer.clipAction(clip).setEffectiveWeight(0).play();
        action.paused = name === 'stow' || name === 'stand' || name === 'idle';
        if (name === 'idle') action.time = Math.max(0,clip.duration-.001);
        actions[name] = action;
    }
    return actions;
}

// Passers-by share the same metre-scale skeleton, expressive face and
// head tracking. Avoid loading all the seated/phone and dialogue assets.
async function loadWalkingBody(runtime,{walk,idle,wave,run,stand,reading,lesson}) {
    const load = url => runtime.loadMotionClip(new MMDLoader(),url,runtime.animationTarget);
    const optional = url => url && load(url).catch(()=>null);
    const [stride,rest,hello,jog,rise,practice,phone] = await Promise.all([
        load(walk),load(idle),load(wave),optional(run),optional(stand),optional(lesson),
        reading && Promise.all(reading.map(load)).catch(()=>null),
    ]);
    const clips = {walk:stride,idle:rest};
    if (jog) clips.run = jog;
    if (rise) clips.stand = rise;
    if (rise && phone) Object.assign(clips,phoneClips(runtime.idolId,...phone));
    for (const track of hello.tracks) track.setInterpolation(THREE.InterpolateLinear);
    return {actions:makeActions(runtime,clips),greeting:{clip:hello,loop:false},
        lesson:practice && {clip:practice,loop:true}};
}

function dialogueMotions(runtime, sit) {
    const {config,indexByPack} = runtime;
    const catalog = visitMotionCatalog(runtime.catalogItems(),indexByPack);
    const cache = new Map();
    function source(file) {
        if (cache.has(file.id)) return cache.get(file.id);
        // Use the same bundled VMD paths as the room, with the configured
        // player library as a fallback for installations with partial packs.
        const load = url => runtime.loadMotionClip(new MMDLoader(),url,runtime.animationTarget);
        const task = load('./'+file.packId+'/'+file.name).catch(()=>load(file.url)).catch(error=>{
            cache.delete(file.id);
            throw error;
        });
        if (cache.size>=20) cache.delete(cache.keys().next().value);
        cache.set(file.id,task);
        return task;
    }
    return createVisitPerformances(
        (line,options)=>config && selectVisitMotion(line,catalog,config,indexByPack,options),
        async ({body,face},seated)=>{
            const [motion,expression] = await Promise.all([
                source(body), face && source(face).catch(()=>null),
            ]);
            const morph = track => track.name.includes('.morphTargetInfluences[');
            const tracks = seated ? composeSeatedBodyTracks(motion.tracks,sit.tracks,motion.duration)
                : motion.tracks.filter(track=>!morph(track));
            if (expression) tracks.push(...expression.tracks.filter(morph));
            for (const track of tracks) track.setInterpolation(THREE.InterpolateLinear);
            return new THREE.AnimationClip(body.id,-1,tracks);
        });
}

function bindPhone(runtime) {
    const phone = runtime.props.get('phone')?.root;
    if (!phone) return null;
    if (runtime.idolId !== 'fktn') {
        phone.position.set(-0.103, 0.035, -0.034);
        phone.quaternion.set(-0.243, 0.492, 0.172, 0.818).normalize();
    }
    phone.traverse(node => {
        if (!node.isMesh) return;
        const material = node.material;
        // Props load after the character materials. Occlude the eye pass
        // just like the hand when the phone crosses the face.
        runtime.applyStencil(material, actorStencilState(material.name, 'bodyAccessory'));
        material.emissiveMap = material.map;
        material.emissive.setScalar(0.25);
    });
    return phone;
}

// The worker's first result after a reset is a seed pose. A scene starting
// already seated needs one solved frame before drawing the lap, otherwise the
// legs are bent while the clothes still hang in the standing bind pose.
function kotoneLap(runtime) {
    const cloth = [];
    const cuffs = [];
    const hips = runtime.model.getObjectByName('Hips');
    const front = runtime.model.getObjectByName('LeftFrontSkirt2_S');
    const hipPosition = new THREE.Vector3(), hemPosition = new THREE.Vector3();
    runtime.model.traverse(node => {
        if (/Skirt|Jacket/.test(node.name)) cloth.push({ node, pose: new THREE.Quaternion() });
        if (/Front(?:Side)?Jacket4_S$/.test(node.name)) cuffs.push({ node, rest: node.quaternion.clone() });
    });
    let seeded = false;
    return (mode, rise, reset) => {
        if (reset) seeded = false;
        const weight = mode === 'stand' || mode === 'sitDown' ? 1 - smoothstep(rise, 0.28, 0.67)
            : ['phone', 'look', 'takePhone', 'sit'].includes(mode) ? 1 : 0;
        if (!weight) {
            seeded = false;
            return;
        }
        // Test physical contact instead of counting worker messages. A reset
        // response can arrive after one or more solved animation frames.
        if (weight > 0.95 && front.getWorldPosition(hemPosition).y < hips.getWorldPosition(hipPosition).y - 0.04) {
            if (!seeded) {
                runtime.secondaryMotion.reset();
                runtime.secondaryMotion.update(1 / 60);
                for (const { node, pose } of cloth) pose.copy(node.quaternion);
                seeded = true;
            } else {
                for (const { node, pose } of cloth) node.quaternion.copy(pose);
            }
        }
        // On this outfit the distal jacket segments curl upwards when both
        // thighs are horizontal. Keep the fold at segment 3 and let the hem
        // follow its tangent, easing back into the simulation as she rises.
        for (const { node, rest } of cuffs) node.quaternion.slerp(rest, 0.95 * weight);
    };
}

function currentPerformance({ mode = 'idle', performance }) {
    if (mode !== 'sit' && mode !== 'idle') return null;
    if (typeof performance?.seated === 'boolean' && performance.seated !== (mode === 'sit')) return null;
    return performance;
}

function bodyDriver(actions, phone, mixer) {
    const entries = Object.entries(actions);
    const start = {};
    const gestures = new Map();
    const blendDuration = 0.20;
    let lastMode = '', elapsed = 0, active = null, blendStart = 0;
    return (dt, state, reset) => {
        const { mode = 'idle', speed = 0 } = state;
        const handlingPhone = mode === 'look' || mode === 'takePhone';
        const changingSeat = mode === 'stand' || mode === 'sitDown';
        const duration = handlingPhone ? lookDuration : changingSeat ? standDuration : 0;
        const beat = currentPerformance(state);
        const clip = beat?.clip || null;
        if (reset || mode !== lastMode || clip !== active) {
            const reversing = !reset && reverseMode[mode] === lastMode;
            const midBlend = elapsed - blendStart < blendDuration;
            elapsed = reversing ? Math.max(0, duration - elapsed) : 0;
            // A reversal samples the same pose, unless we're still blending
            // out of the earlier idle or gesture. Keep those partial weights.
            blendStart = reset || (reversing && !midBlend) ? -blendDuration : elapsed;
            for (const [name, action] of entries) {
                start[name] = action.weight;
                if (name!=='idle' && (reset || !action.enabled)) action.time = 0;
            }
            for (const action of gestures.keys()) gestures.set(action,action.weight);
            active = clip;
            if (clip) {
                const action = mixer.clipAction(clip).reset();
                action.setLoop(beat.loop ? THREE.LoopRepeat : THREE.LoopOnce,Infinity);
                action.clampWhenFinished = !beat.loop;
                action.setEffectiveWeight(0).play();
                gestures.set(action,0);
            }
            lastMode = mode;
        }
        elapsed = duration && Number.isFinite(state.modeTime) ? clamp(state.modeTime, 0, duration) : elapsed + dt;
        const blend = smoothstep(elapsed - blendStart, 0, blendDuration);
        // Share one timeline in both directions so the prop changes visibility
        // at the same hand position even when interrupted at the pocket.
        const lookTime = mode === 'takePhone' ? lookDuration - elapsed : elapsed;
        const lower = smoothstep(lookTime, 0.18, 0.46);
        const release = smoothstep(lookTime, 0.81, lookDuration);
        if (handlingPhone) actions.stow.time = lerp(2.85, 1.72, smoothstep(lookTime, 0.20, 0.93));
        if (phone) phone.visible = mode === 'phone' || (handlingPhone && lookTime < 0.81);
        // Frame zero of standup-001 matches the last seated frame. Stop at
        // the planted pose, before the long standing hold in the source clip.
        if (handlingPhone || mode === 'sit') actions.stand.time = 0;
        if (changingSeat) {
            const rise = Math.min(1, elapsed / standDuration);
            actions.stand.time = (mode === 'sitDown' ? 1 - rise : rise) * 1.88;
        }
        let targets = active ? {} : { [mode === 'sit' || changingSeat ? 'stand' : mode]: 1 };
        if (handlingPhone) targets = { phone: 1 - lower, stow: lower - release, stand: release };
        for (const [name, action] of entries) {
            const weight = lerp(start[name], targets[name] || 0, blend);
            action.enabled = weight > 0;
            action.setEffectiveWeight(weight);
        }
        let gestureWeight = 0;
        for (const [action,from] of gestures) {
            const current = action.getClip()===active;
            const weight = lerp(from,current ? 1 : 0,blend);
            if (!current && weight<=0) {
                action.stop();
                mixer.uncacheClip(action.getClip());
                gestures.delete(action);
                continue;
            }
            action.setEffectiveWeight(weight);
            gestureWeight += weight;
        }
        // Median planted-toe velocities of the two clips, in metres/second.
        actions.walk.timeScale = clamp(speed / 1.13, 0.45, 1.6);
        if (actions.run) actions.run.timeScale = clamp(speed / 1.55, 0.55, 1.65);
        return gestureWeight;
    };
}

function gazeDriver(root, stage, head, phone) {
    const neck = head.parent;
    const baseHead = new THREE.Quaternion(), baseNeck = new THREE.Quaternion();
    const target = new THREE.Vector3(), origin = new THREE.Vector3(), forward = new THREE.Vector3();
    const turn = new THREE.Quaternion(), angles = new THREE.Euler(0, 0, 0, 'YXZ');
    let yaw = 0, pitch = 0, applied = false;
    return {
        restore() {
            if (!applied) return;
            head.quaternion.copy(baseHead);
            neck.quaternion.copy(baseNeck);
        },
        apply(dt, { mode, lookAt }, reset, gestureWeight) {
            baseHead.copy(head.quaternion);
            baseNeck.copy(neck.quaternion);
            applied = true;
            const reading = !lookAt && (mode === 'phone' || mode === 'takePhone') && phone?.visible;
            let turnYaw = 0, tilt = 0;
            if (reading || lookAt) {
                if (reading) phone.getWorldPosition(target);
                else stage.root.localToWorld(target.set(lookAt.x, lookAt.y ?? 1.55, lookAt.z));
                root.worldToLocal(target);
                root.worldToLocal(head.getWorldPosition(origin));
                target.sub(origin);
                target.y -= 0.06;
                root.worldToLocal(head.localToWorld(forward.set(0, 0, 1))).sub(origin);
                const strength = mode === 'stand' || mode === 'sitDown' ? 0.48 : mode === 'run' ? 0.65 : 1;
                // Offset the authored head turn instead of cancelling a nod,
                // shake or bow to keep the face locked on the listener.
                const correction = 1 - .85*gestureWeight;
                turnYaw = strength * clamp(wrapAngle(Math.atan2(target.x, target.z) - correction*Math.atan2(forward.x, forward.z)), -0.98, 0.98);
                tilt = strength * clamp(-Math.atan2(target.y, Math.hypot(target.x, target.z)) + correction*Math.asin(clamp(forward.y, -1, 1)), -0.46, 0.48);
            }
            const turnStep = damp(yaw, turnYaw, 7, dt) - yaw;
            yaw = reset ? turnYaw : yaw + clamp(turnStep, -dt*2.6, dt*2.6);
            pitch = reset ? tilt : damp(pitch, tilt, 11, dt);
            // Leave the hips and foot contact untouched even for a doorway
            // behind the seat. The caller owns the actor's whole-body yaw.
            neck.quaternion.premultiply(turn.setFromEuler(angles.set(pitch * 0.38, yaw * 0.38, 0)));
            head.quaternion.premultiply(turn.setFromEuler(angles.set(pitch * 0.62, yaw * 0.62, 0)));
        },
    };
}

function faceDriver(runtime, skins, id) {
    let blink = id === 'fktn' ? 2.4 : 1.65;
    // Authored facial-all-jiai1-egao1, ikari1-ikari1, yowaki1-ikari1 and odoroku-001.
    const channels = {
        'b_brow.brow_002': ['happy', 1], 'b_eye.eye_003': ['happy', 0.30], mouth_031: ['happy', 0.90],
        'b_brow.brow_003': ['angry', 1], 'b_brow.brow_001': ['sad', 1], mouth_014: ['frown', 1],
        'b_brow.brow_013': ['surprised', 0.17], 'b_eye.eye_008': ['surprised', 0.44], mouth_007: ['surprised', 0.70],
    };
    const bindings = Object.entries(channels);
    let lastClip, animated = new Set();
    const weights = { happy: 0, angry: 0, sad: 0, surprised: 0, frown: 0 };
    return (dt, state, reset) => {
        const { talking = false, talkLevel, face = 'neutral' } = state;
        // The mixer can hold a constant expression without rewriting its
        // weights every frame. Procedural smiles must not overwrite it.
        const clip = currentPerformance(state)?.clip;
        if (clip !== lastClip) {
            lastClip = clip;
            animated = new Set(clip?.tracks.filter(t=>t.name.includes('.morphTargetInfluences[')).map(t=>t.name));
        }
        const mood = ['very-happy', 'joyful', 'smile'].includes(face) ? 'happy' : face;
        for (const name of ['happy', 'angry', 'sad', 'surprised']) {
            const goal = !animated.size && mood === name ? 1 : 0;
            weights[name] = reset ? goal : damp(weights[name], goal, 9, dt);
        }
        weights.frown = weights.angry + weights.sad;
        if (talking && Number.isFinite(talkLevel)) runtime.setTalkLevel(talkLevel);
        else if (runtime.talkLevelDriven || runtime.talking !== talking) {
            if (runtime.talkLevelDriven) runtime.setTalkLevel(0, { active: false });
            runtime.setTalking(talking);
        }
        blink -= dt;
        if (blink < -0.11) blink = 2.3 + Math.random() * 3;
        for (const skin of skins) {
            const dict = skin.morphTargetDictionary, values = skin.morphTargetInfluences;
            const bound = key => animated.size && animated.has(skin.uuid+'.morphTargetInfluences['+dict[key]+']');
            if (!bound('b_eye.eye_001')) values[dict['b_eye.eye_001']] = Math.max(0, 1 - Math.abs(blink) / 0.105);
            for (const [key, [name, weight]] of bindings) {
                if (dict[key] != null && !bound(key)) values[dict[key]] = weights[name] * weight;
            }
        }
    };
}

/**
 * Positions and lookAt are in stage-local metres, yaw zero faces +Z.
 * The seat is 0.283 m behind the standing origin. Pass reset on teleport.
 * phone -> look -> sit -> stand -> run / walk -> idle
 * idle -> sitDown -> sit -> takePhone -> phone (lookAt overrides the screen).
 * modeTime is optional elapsed seconds in each transition. On reversal use
 * duration - previousTime or omit modeTime to mirror the last sample.
 */
export async function loadVisitActor(stage, camera, library, id, options = {}) {
    const idol = library.idols.find(item => item.id === id);
    if (!idol?.model) throw new Error('找不到角色模型 ' + id);
    const modelKey = idol.model.replace(/\.glb$/i, '').replace(/-glb-hair-layer$/i,'');
    const base = options.base ?? ('./output/' + modelKey + '/');
    const modelUrl = base + idol.model;
    const walking = options.walking;
    const loader = new GLTFLoader();
    if (walking?.images?.embedded) loader.register(walking.images.embedded);
    const { scene: model } = await loader.loadAsync(modelUrl);
    const root = new THREE.Group();
    root.name = 'visit-' + id;
    root.add(model, contactShadow());
    const runtime = options.runtime;
    let disposed = false, first = true;
    function dispose() {
        if (disposed) return;
        disposed = true;
        root.removeFromParent();
        runtime.stageScene = null; // The room and camera outlive this actor.
        runtime.animationMixer?.stopAllAction();
        runtime.animationMixer?.uncacheRoot(model);
        runtime.dispose();
        const assets = new Set();
        root.traverse(child => {
            if (!child.isMesh) return;
            assets.add(child.geometry);
            if (child.skeleton) assets.add(child.skeleton);
            for (const material of [child.material].flat()) {
                assets.add(material);
                for (const value of Object.values(material)) if (value?.isTexture) assets.add(value);
            }
        });
        for (const asset of assets) asset.dispose();
    }
    try {
        const skins = bindActor(runtime, model, camera, stage, id, modelKey);
        runtime.bindVisemeMorphs(idol);
        const [{actions,sit,greeting,lesson}] = await Promise.all([
            walking ? loadWalkingBody(runtime,walking) : loadBody(runtime),
            runtime.loadGakumasTextures(walking?.textures ?? characterTextures(base,id,modelKey),walking?.images?.external),
            walking ? null : runtime.prepare(),
        ]);
        runtime.applyGakumasMaterials();
        if (walking) {
            const textures = [...collectSceneTextures(model),...runtime.gakumasTextures.map(t=>t.texture)];
            shareDuplicateTextureSources(textures);
            await downscaleTextureSources(textures,{maxDimension:runtime.textureMaxDimension});
            await Promise.all([
                idol.secondaryMotionProfile !== false && runtime.bindSecondaryMotion(model,modelUrl),
                actions.phone && runtime.loadPhoneProp(id),
            ]);
        } else {
            await Promise.all([runtime.bindSecondaryMotion(model, modelUrl), runtime.loadPhoneProp(id)]);
        }
        const head = runtime.gakumasHeadBone;
        const phone = bindPhone(runtime);
        const grip = phone && id === 'fktn' ? createKotonePhoneGrip(model, phone) : null;
        const lap = actions.stand && modelKey === 'fktn-casl' ? kotoneLap(runtime) : null;
        const motions = walking ? null : dialogueMotions(runtime,sit);
        const animate = bodyDriver(actions, phone, runtime.animationMixer);
        const gaze = gazeDriver(root, stage, head, phone);
        const face = faceDriver(runtime, skins, id);
        const location = new THREE.Vector3();
        if (!walking) stage.scene.add(root);
        function update(dt, state) {
            if (disposed) return;
            // Optional event packs may be absent in a partial library. Keep
            // the actor animated while the simulation continues off screen.
            if (walking) {
                if (state.mode === 'run' && !actions.run) state = {...state,mode:'walk'};
                if (['phone','look','takePhone'].includes(state.mode) && !phone) state = {...state,mode:'sit'};
                if (['stand','sitDown','sit'].includes(state.mode) && !actions.stand) state = {...state,mode:'idle'};
            }
            const { x, y = 0, z, yaw = 0 } = state;
            root.position.copy(stage.root.localToWorld(location.set(x, y, z)));
            root.rotation.y = stage.root.rotation.y + yaw;
            const reset = first || state.reset;
            first = false;
            grip?.restore();
            gaze.restore();
            const gestureWeight = animate(dt, state, reset);
            face(dt, state, reset);
            if (reset) {
                runtime.animationMixer.update(0);
                runtime.secondaryMotion.reset();
                runtime.physicsProxy?.reset();
            }
            runtime.updateFrame(dt,{background:!!state.background});
            if (phone?.visible) grip?.apply();
            lap?.(state.mode, actions.stand.time, reset);
            gaze.apply(dt, state, reset, gestureWeight);
        }
        return { root, model, head, phone, update, dispose, motions, standDuration, lookDuration, greeting, lesson };
    } catch (error) {
        dispose();
        throw error;
    }
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { LivePortraitRuntime } from './live-portrait.js';
import { configureGlbAnimationTarget } from './live-portrait-model.js';
import { GAKUMAS_LOOK } from './gakumas-look.js';

const modelFolder = './output/hski-schl-0000/';
const walkFile = 'motions/cmmn-body/mot_all_chr_cmmn_walk-001_lp_b.vmd';
const idleFile = 'motions/cmmn-body/mot_lesson_chr_cmmn_cmmn-vo-idle-001_lp_b.vmd';

function contactShadow() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const shade = ctx.createRadialGradient(64,64,0,64,64,64);
    shade.addColorStop(0,'rgba(32,19,21,0.44)');
    shade.addColorStop(1,'rgba(32,19,21,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0,0,128,128);
    const material = new THREE.MeshBasicMaterial({
        map:new THREE.CanvasTexture(canvas), transparent:true, depthWrite:false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.74,0.95),material);
    mesh.rotation.x = -Math.PI/2;
    mesh.position.y = 0.004;
    return mesh;
}

// Share the preview's renderer. Use the player's original GLB rest pose,
// VMD retargeting and outfit-specific cloth/hair solver in metre units.
export async function loadExplorationIdol(stage, camera, library) {
    const idol = library.idols.find(item => item.id === 'hski');
    const local = (await fetch(modelFolder+idol.model, {method:'HEAD'})).ok;
    const base = local ? modelFolder : library.r2.baseUrl + '/' + idol.pack + '/';
    const modelUrl = base + idol.model;
    const motionBase = (await fetch('./'+walkFile,{method:'HEAD'})).ok ? './' : library.r2.baseUrl+'/';
    const runtime = new LivePortraitRuntime(null);
    const root = new THREE.Group();
    const {scene:model} = await new GLTFLoader().loadAsync(modelUrl);
    const skins = [];
    model.traverse(child => {
        if (!child.isMesh) return;
        if (child.isSkinnedMesh) {
            skins.push(child);
            child.frustumCulled = false;
        }
        const packed = child.geometry.getAttribute('_gakumas_vertex_color') || child.geometry.getAttribute('color');
        if (packed?.itemSize === 4) {
            child.geometry.setAttribute('gakumasVertexColor',packed);
            child.geometry.userData.gakumasPackedVertexColor = true;
        }
        for (const material of [child.material].flat()) {
            material.vertexColors = false;
            material.name = material.name.replace(/\s*\[(?:HairPortFallback|GLB)\]/g,'').trim();
            if (material.map) material.userData.gakumasEmbeddedBaseMap = material.map;
        }
    });
    const {animationTarget} = configureGlbAnimationTarget(model,skins);
    const eyelids = skins.filter(skin => skin.morphTargetDictionary?.['b_eye.eye_001'] != null);
    const mixer = new THREE.AnimationMixer(model);
    Object.assign(runtime, {
        camera, model, animationTarget, animationMixer:mixer, modelFormat:'glb',
        modelKey:'hski-schl-0000', idolId:idol.id, stageScene:stage, scene:stage.scene,
        gakumasHeadBone:model.getObjectByName('Head'),
        keyLight:new THREE.DirectionalLight(GAKUMAS_LOOK.keyColor,GAKUMAS_LOOK.key),
        rimLight:new THREE.DirectionalLight(0xffffff,1),
    });
    runtime.captureRestPose(model);
    runtime.attention.bind(model);
    root.add(model, contactShadow());
    const files = ['eye_def','eye_sdw','fce_def','fce_sdw','hir_def','hir_hhl','hir_sdw','hirco_def','hirco_sdw','rmp',
        'bdy_def','bdy_rma','bdy_sdw'].map(suffix => {
        const name = 't_chr_hski-' + (suffix.startsWith('bdy') ? 'schl' : 'base') + '-0000_' + suffix + '.png';
        return {name,url:base+'Texture2D/'+name};
    });
    const [walkClip,idleClip] = await Promise.all([
        runtime.loadMotionClip(new MMDLoader(),motionBase+walkFile,animationTarget),
        runtime.loadMotionClip(new MMDLoader(),motionBase+idleFile,animationTarget),
        runtime.loadGakumasTextures(files),
    ]);
    runtime.applyGakumasMaterials();
    runtime.secondaryMotion.worldScale = 1;
    await runtime.bindSecondaryMotion(model,modelUrl);
    const walking = mixer.clipAction(walkClip).setEffectiveWeight(0).play();
    const idle = mixer.clipAction(idleClip).play();
    stage.scene.add(root);
    const location = new THREE.Vector3();
    let blend = 0, blink = 2.4;
    return {
        root,
        update(roamer,dt,reset = false) {
            const [x,z] = roamer.position;
            root.position.copy(stage.root.localToWorld(location.set(x,0,z)));
            root.rotation.y = stage.root.rotation.y + roamer.heading;
            if (reset) {
                runtime.physicsProxy?.reset();
                runtime.secondaryMotion.reset();
                blend = 0;
                idle.time = walking.time = 0;
            }
            const moving = roamer.speed > 0;
            const pivot = !moving && !roamer.paused && roamer.route.length > 0;
            blend = THREE.MathUtils.damp(blend,moving ? 1 : pivot ? 0.42 : 0,11,dt);
            // Median planted-toe speed in the school uniform clip, in metres/s.
            walking.setEffectiveWeight(blend).setEffectiveTimeScale(moving ? roamer.speed/1.10 : 0.8);
            if (blend > 0.99) idle.time = 0;
            idle.setEffectiveWeight(1-blend);
            runtime.updateFrame(dt);
            blink -= dt;
            if (blink < -0.11) blink = 2.3 + Math.random()*3;
            for (const skin of eyelids) {
                skin.morphTargetInfluences[skin.morphTargetDictionary['b_eye.eye_001']] = Math.max(0,1-Math.abs(blink)/0.105);
            }
            runtime.updateGakumasUniforms();
        },
    };
}

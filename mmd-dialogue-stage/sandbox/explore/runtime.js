import * as THREE from 'three';
import { StageRenderer } from '../../stage-renderer.js';
import { GakumasSceneStage } from '../../gakumas-scene.js';
import { buildSceneSpace } from '../../exploration-scene-space.js';
import { loadCampus } from '../../exploration-campus.js';
import { createEnvironmentAO } from '../../exploration-ambient.js';
import { createExploreSession } from './session.js';

// The host owns input, the animation loop and all sandbox decisions. A host
// sharing its renderer with Beat keeps ownership of that renderer as well.
export function createExploreRuntime({canvas, output:shared, urls, colliders, status = () => {}, prepareCast}) {
    const output = shared || new StageRenderer(canvas);
    const camera = new THREE.PerspectiveCamera(64,1,0.027,450);
    const sight = new THREE.Vector3();
    const session = createExploreSession({load,present});
    let aoEnabled = true, disposed = false;

    async function load({sceneId,pose,via},signal) {
        const scene = new THREE.Scene();
        const isCurrent = () => !signal.aborted;
        let stage, cast, crowd;
        function discardCast() {
            cast?.dispose();
            cast = null;
        }
        function dispose() {
            crowd?.dispose();
            if (!crowd) discardCast();
            stage?.unload();
        }
        try {
            const outdoor = sceneId === 'campus';
            // Only the host decides which scenes have an ambient cast.
            cast = await prepareCast?.({sceneId,scene,camera,output,pose,signal,colliders,via});
            if (!isCurrent()) return discardCast();
            signal.addEventListener('abort',discardCast,{once:true});
            if (outdoor) {
                stage = await loadCampus(scene,urls,colliders,isCurrent,status);
            } else {
                stage = new GakumasSceneStage({scene});
                await stage.load(urls.get(sceneId),{isCurrent});
                if (isCurrent() && stage.sidecar?.scene !== sceneId) throw new Error('资源与场景编号不一致');
            }
            if (!isCurrent()) {
                dispose();
                return;
            }
            const space = outdoor ? {...stage.space} : buildSceneSpace(stage,colliders[sceneId]);
            crowd = cast?.attach(stage,space);
            if (crowd) space.clearStep = crowd.clearStep;
            else discardCast();
            return {scene,stage,crowd,space,ao:createEnvironmentAO(stage),dispose};
        } catch (error) {
            dispose();
            throw error;
        } finally {
            signal.removeEventListener('abort',discardCast);
        }
    }

    function present(view) {
        const {stage} = view.layer;
        camera.far = view.sceneId === 'campus' ? 1500 : 450;
        camera.updateProjectionMatrix();
        stage.ensureCameraRange?.(camera);
        output.postPass.apply(stage.post);
        draw(view,0,false);
    }

    function draw(view,dt,allowGreeting) {
        const {pose,layer:{scene,stage,crowd,ao}} = view;
        const {x,y,z,yaw,pitch} = pose;
        const campus = view.sceneId === 'campus';
        const {renderer,postPass,lookPass} = output;
        // A centimetre-scale near plane loses the distant track markings.
        const near = !campus ? .027 : pose.fly && y>40 ? 1.5 : .12;
        if (camera.near !== near) {
            camera.near = near;
            camera.updateProjectionMatrix();
            postPass.resetHistory = true;
        }
        stage.root.localToWorld(camera.position.set(x,y,z));
        camera.lookAt(stage.root.localToWorld(sight.set(x+Math.sin(yaw),y+Math.tan(pitch),z-Math.cos(yaw))));
        camera.updateMatrixWorld();
        const progress = crowd?.update(dt,pose,allowGreeting);
        const occlusion = aoEnabled && postPass.active ? ao : null;
        occlusion?.update(pose);
        const drawForeground = occlusion && crowd?.foreground;
        const render = () => crowd ? crowd.draw(!!drawForeground) : renderer.render(scene,camera);
        if (postPass.active) {
            const hdr = postPass.usesSceneHDR;
            // Campus uses local reflection probes. Reflecting every flat
            // surface in screen space turns the grass into a mirror.
            const texture = postPass.render(() => stage.withPostProcessing(postPass,render),camera,{
                present:hdr,captureSpace:!campus,occlusion,drawForeground,
            });
            if (!hdr) lookPass.presentTexture(texture);
        } else lookPass.render(render);
        return progress;
    }

    function resize() {
        const size = output.syncSize();
        if (!size) return;
        camera.aspect = size.width / size.height;
        camera.updateProjectionMatrix();
        output.postPass.resetHistory = true;
    }
    function frame(dt, allowGreeting = true) {
        if (session.active && !session.loading) return draw(session.active,dt,allowGreeting);
    }
    function dispose() {
        if (disposed) return;
        disposed = true;
        session.dispose();
        if (!shared) output.dispose();
    }
    resize();
    return {session,frame,resize,dispose,
        resetHistory() { output.postPass.resetHistory = true; },
        setAO(enabled) { aoEnabled = enabled; output.postPass.resetHistory = true; },
    };
}

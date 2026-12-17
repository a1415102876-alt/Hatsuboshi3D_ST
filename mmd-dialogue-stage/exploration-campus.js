import * as THREE from 'three';
import { GakumasSceneStage } from './gakumas-scene.js';
import { placements, campusSceneId, assembleCampus } from './exploration-campus-space.js';

const labels = {toschool:'正门',courtyard:'中庭',ground:'操场',schoolgarden:'花园',rooftop:'天台',hallexterior:'礼堂'};

export async function loadCampus(scene,urls,colliders,isCurrent,status) {
    const root = new THREE.Group(), stages = [], parts = {};
    root.name = 'campus';
    let layout, installed = false;
    function unload() {
        root.removeFromParent();
        layout?.dispose();
        for (const stage of stages) stage.unload();
    }
    // Build off-screen. An interrupted load cannot attach stale meshes
    // or reconfigure the single-scene viewer's sky and post-processing.
    try {
        const entries = Object.entries(placements);
        for (const [key,{x,y,z,yaw}] of entries) {
            const id = campusSceneId(key);
            const stage = new GakumasSceneStage({scene:root});
            stages.push(stage);
            status('正在加载学园 · '+labels[key]+'　'+stages.length+' / '+entries.length);
            await stage.load(urls.get(id),{isCurrent});
            if (!isCurrent()) return;
            if (stage.sidecar?.scene !== id) throw new Error('场景编号不一致 '+id);
            stage.root.position.set(x,y,z);
            stage.root.rotation.set(0,yaw,0);
            stage.root.scale.setScalar(1);
            stage.root.updateMatrixWorld(true);
            const {shared} = stage;
            shared.gkSceneScale.value = 1;
            shared.gkSceneFromWorld.value.setFromMatrix4(new THREE.Matrix4().makeRotationY(-yaw));
            shared.gkWorldToScene.value.copy(stage.root.matrixWorld).invert();
            // The six original camera-centred fog spheres have different
            // boundaries. Use one sky and one grade for the whole campus.
            shared.gkFogDensity.value = 0;
            if (stage !== stages[0]) {
                if (stage.sky) stage.sky.visible = false;
                shared.gkSkyMap.value = stages[0].shared.gkSkyMap.value;
            }
            parts[key] = stage.gltf.scene;
        }
        status('正在连接道路与楼梯…');
        layout = assembleCampus(parts,colliders);
        root.add(...layout.connections);
        scene.add(root);
        installed = true;
        return {
            root,space:layout.space,post:stages[0].post,unload,
            zones:Object.fromEntries(entries.map(([key],i)=>[key,stages[i]])),
            withPostProcessing(post,draw) {
                for (const stage of stages) stage.shared.gkDeferGrade.value = post.usesSceneHDR ? 1 : 0;
                try { return draw(); }
                finally { for (const stage of stages) stage.shared.gkDeferGrade.value = 0; }
            },
        };
    } finally {
        if (!installed) unload();
    }
}

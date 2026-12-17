import { Matrix4, Vector3 } from './vendor/three/build/three.module.js';
import { LiveActorShadow } from './gakumas-live-actor-shadow.js';

// The idols cast onto the environment only. Publishing this depth map as
// stage.liveActorShadow would also project it onto skin, hair and costumes.
export function createCampusShadows(campus) {
    const pass = new LiveActorShadow({units:1,size:1024,strength:.98});
    const zones = new Map();
    const receivers = new Map();
    for (const [key,stage] of Object.entries(campus.zones)) {
        const light = stage.sceneLightEntries.find(entry=>entry.position[3]===0);
        const sun = new Vector3().fromArray(light?.direction ?? [.34,-.78,-.53])
            .transformDirection(stage.root.matrixWorld);
        const matrix = new Matrix4();
        const ground = pass.uniforms.gkActorShadowParams.value.clone();
        receivers.set(stage.shared.gkWorldToScene,{
            ...pass.uniforms,gkActorShadowMatrix:{value:matrix},
            gkActorShadowParams:{value:ground},gkActorShadowIndirect:{value:0},
        });
        zones.set(key,{stage,matrix,sun,ground});
    }
    pass.attach(campus.root,material=>receivers.get(material.uniforms.gkWorldToScene));

    const models = [];
    function update(renderer,camera,casters) {
        // Walks are clustered around each zone's landmarks. Use the closest
        // visible group's baked sunlight, never the orbit of the player's view.
        models.length = 0;
        for (const a of casters) models.push(a.actor.model);
        const sun = zones.get(casters[0]?.zone)?.sun;
        pass.update(renderer,camera,models,campus.root,sun);
        for (const [key,{stage,matrix,ground}] of zones) {
            ground.copy(pass.uniforms.gkActorShadowParams.value);
            if (!casters.some(a=>a.zone===key)) ground.w = 0;
            if (ground.w) matrix.multiplyMatrices(pass.uniforms.gkActorShadowMatrix.value,stage.root.matrixWorld);
        }
    }
    return {update,dispose:()=>pass.dispose()};
}

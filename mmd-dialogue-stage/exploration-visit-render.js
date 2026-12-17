import { LivePortraitRuntime, setLivePictureOptions } from './live-portrait.js';
import { normalizeSandboxPicture, SANDBOX_PICTURE_KEY } from './sandbox/sandbox-picture.js';

function readPicture() {
    try {
        return normalizeSandboxPicture(JSON.parse(localStorage.getItem(SANDBOX_PICTURE_KEY)));
    } catch {
        return normalizeSandboxPicture(null);
    }
}

// The classroom already places both models in one scene. Use the player's
// single-view pipeline without moving either model out of its walking root.
export function createVisitRenderer(canvas) {
    setLivePictureOptions(readPicture());
    const shadowMapSize = 2048;
    const host = new LivePortraitRuntime(canvas,{shadowMapSize});
    const guest = new LivePortraitRuntime(null,{shadowMapSize});
    const { scene, camera, stage, postPass } = host;
    camera.near = .027;
    camera.far = 450;
    guest.keyLight = host.keyLight;
    guest.rimLight = host.rimLight;
    guest.characterShadowLight = host.characterShadowLight.clone();
    scene.add(guest.characterShadowLight,guest.characterShadowLight.target);
    const layers = [{guest}];
    const actors = [host,guest];
    for (const actor of actors) {
        // Here the GLB and the room share metre units. The fixed-camera
        // player scales its actors up by 12.5 before fitting these passes.
        actor.outline.thickness = .0022;
        actor.characterShadowFit.radius = 1.1;
    }
    function resize() {
        const size = stage.syncSize();
        if (!size) return;
        camera.aspect = size.width / size.height;
        camera.updateProjectionMatrix();
        postPass.resetHistory = true;
    }
    function draw() {
        camera.updateMatrixWorld();
        let motion = 0;
        for (const [slot,actor] of actors.entries()) {
            const root = actor.model.parent;
            const light = actor.characterShadowLight;
            light.visible = root.visible;
            if (!light.visible) continue;
            const center = root.getWorldPosition(actor.characterShadowFit.center);
            center.y += .8;
            stage.bindShadowMap(light,slot);
            actor.updateGakumasUniforms();
            if (postPass.modules.taa) motion = Math.max(motion,actor.taaMotionHint());
        }
        postPass.setMotionHint(motion);
        host.activeMergedGuests = guest.characterShadowLight.visible ? layers : null;
        try {
            // Includes the two hair overlays, outlines and one combined
            // scene grade. drawPortrait also handles non-HDR renderers.
            host.drawPortrait();
        } finally {
            host.activeMergedGuests = null;
        }
    }
    return {scene,camera,actors,postPass,resize,draw,cut(){postPass.resetHistory=true;}};
}

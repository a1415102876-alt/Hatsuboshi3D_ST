import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/build/three.module.js';
import { createCampusShadows } from '../exploration-campus-shadows.js';

function fixture() {
    const root = new THREE.Group();
    function zone(x,y,z,yaw) {
        const floor = new THREE.Group();
        floor.position.set(x,y,z);
        floor.rotation.y = yaw;
        root.add(floor);
        floor.updateWorldMatrix(true,false);
        const shared = {gkWorldToScene:{value:floor.matrixWorld.clone().invert()}};
        const material = new THREE.ShaderMaterial({
            uniforms:{...shared},fragmentShader:`void main() {
                vec3 color = gkApplyFog(indirect + direct * gkDirectScale + emission + waterEmission + base.rgb * gkEmission);
            }`,
        });
        floor.add(new THREE.Mesh(new THREE.PlaneGeometry(),material));
        return {root:floor,shared,material,sceneLightEntries:[
            {position:[0,0,0,1],direction:[1,0,0]},
            {position:[0,0,0,0],direction:[.3,-.8,-.5]},
        ]};
    }
    const gate = zone(0,0,0,0), court = zone(1,-1.83,-108,-Math.PI/2);
    // The combined map reuses materials across several scene subtrees.
    gate.root.add(new THREE.Mesh(new THREE.PlaneGeometry(),court.material));
    const shadow = createCampusShadows({root,zones:{gate,court}});
    const camera = new THREE.PerspectiveCamera();
    const renderer = {
        autoClear:true,shadowMap:{autoUpdate:true},target:null,clears:0,draws:[],
        getRenderTarget(){return this.target;},
        setRenderTarget(target){this.target=target;},
        clear(){this.clears++;},
        render(model,light) {this.draws.push(model); this.light=light;},
    };
    function idol(zone,x,y,z) {
        const actor = new THREE.Group();
        const model = new THREE.Mesh(new THREE.BoxGeometry(.5,1.6,.35));
        model.position.y=.8;
        actor.add(model);
        root.add(actor);
        actor.position.set(x,y,z);
        return {zone,actor:{root:actor,model}};
    }
    return {gate,court,shadow,camera,renderer,idol};
}

test('rotated campus paving follows its original sun while the camera moves',()=>{
    const {gate,court,shadow,camera,renderer,idol} = fixture();
    const a = idol('court',-8.5,-1.83,-108);
    shadow.update(renderer,camera,[a]);
    const {uniforms,fragmentShader} = court.material;
    assert.equal(fragmentShader.match(/uniform sampler2D gkActorShadowMap;/g).length,1);
    assert.equal(gate.material.uniforms.gkActorShadowParams.value.w,0);
    assert.equal(uniforms.gkActorShadowParams.value.w,1);
    assert.equal(uniforms.gkActorShadowIndirect.value,0);
    const direction = new THREE.Vector3(.3,-.8,-.5).transformDirection(court.root.matrixWorld);
    assert.ok(renderer.light.getWorldDirection(new THREE.Vector3()).distanceTo(direction)<1e-8);
    const world = a.actor.root.position.clone();
    const projected = world.clone().project(renderer.light).multiplyScalar(.5).addScalar(.5);
    const stagePoint = world.applyMatrix4(court.shared.gkWorldToScene.value);
    const matrix = uniforms.gkActorShadowMatrix.value.clone();
    assert.ok(stagePoint.applyMatrix4(matrix).distanceTo(projected)<1e-8);
    camera.position.set(-12,2,-100);
    camera.lookAt(-8,0,-108);
    shadow.update(renderer,camera,[a]);
    assert.ok(uniforms.gkActorShadowMatrix.value.equals(matrix));
    assert.ok(uniforms.gkActorShadowReach.value*renderer.light.far<4);
    a.actor.root.position.x += .5;
    shadow.update(renderer,camera,[a]);
    assert.equal(a.actor.model.matrixWorld.elements[12],-8);
    assert.ok(!uniforms.gkActorShadowMatrix.value.equals(matrix));
    shadow.dispose();
});

test('nearby idols cast onto the environment without receiving their shared depth map',()=>{
    const {gate,court,shadow,camera,renderer,idol} = fixture();
    const cast = [idol('gate',0,0,1),idol('gate',3,0,-4)];
    shadow.update(renderer,camera,cast);
    assert.equal(renderer.clears,1);
    assert.deepEqual(renderer.draws,cast.map(a=>a.actor.model));
    const depth = gate.material.uniforms.gkActorShadowMap.value;
    assert.ok(depth.isDepthTexture);
    assert.equal(gate.material.uniforms.gkActorShadowParams.value.w,1);
    assert.equal(gate.material.uniforms.gkActorShadowParams.value.x,.98);
    assert.equal(gate.liveActorShadow,undefined);
    assert.equal(renderer.target,null);
    shadow.update(renderer,camera,[idol('court',-10,-1.83,-119)]);
    assert.equal(court.material.uniforms.gkActorShadowMap.value,depth);
    assert.equal(court.liveActorShadow,undefined);
    assert.equal(gate.material.uniforms.gkActorShadowParams.value.w,0);
    assert.equal(court.material.uniforms.gkActorShadowParams.value.w,1);
    shadow.update(renderer,camera,[]);
    assert.equal(renderer.clears,2);
    assert.equal(court.material.uniforms.gkActorShadowParams.value.w,0);
    shadow.dispose();
    assert.equal(court.liveActorShadow,undefined);
});

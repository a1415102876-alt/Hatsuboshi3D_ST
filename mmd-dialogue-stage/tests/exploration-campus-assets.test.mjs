import test from 'node:test';
import assert from 'node:assert/strict';
import { bitmapOptions, createUploadQueue, selectCampusMorphs, streamResidents } from '../exploration-campus-assets.js';
import { arrivalIdol } from '../exploration-campus-routes.js';

test('arrival selects a nearby character and avoids remote prefetch for a distant view',()=>{
    assert.equal(arrivalIdol(),'hmsz');
    assert.equal(arrivalIdol({x:-8,z:-108}),'fktn');
    assert.equal(arrivalIdol({x:300,z:200}),undefined);
});

test('campus faces keep speech, blink and weighted shapes aligned across split meshes',()=>{
    const names = ['b_eye.eye_001','mouth_032','extra','mouth_031','base','custom','mouth_026'];
    const targets = names.map((_,i)=>({POSITION:i,NORMAL:i+10}));
    const mesh = {extras:{targetNames:names},primitives:[{targets},{targets}],weights:[0,0,0,0,.2,0,0]};
    const json = {meshes:[mesh],nodes:[{mesh:0,weights:[0,0,0,0,0,.5,0]}]};
    const authored = structuredClone(json);
    authored.animations = [{channels:[{target:{path:'weights'}}]}];
    selectCampusMorphs(authored);
    assert.deepEqual(authored.meshes,json.meshes);
    selectCampusMorphs(json);
    assert.deepEqual(mesh.extras.targetNames,names.filter(n=>n!=='extra'));
    assert.deepEqual(mesh.weights,[0,0,0,.2,0,0]);
    assert.deepEqual(json.nodes[0].weights,[0,0,0,0,.5,0]);
    for (const p of mesh.primitives) assert.deepEqual(p.targets.map(t=>t.NORMAL),[10,11,13,14,15,16]);
});

test('PNG decoding keeps aspect ratio, data channels and the authored ramp orientation',()=>{
    const view = new DataView(new ArrayBuffer(24));
    view.setUint32(0,0x89504e47);
    view.setUint32(12,0x49484452);
    view.setUint32(16,2048);
    view.setUint32(20,1024);
    assert.deepEqual(bitmapOptions(view.buffer,768,true),{
        resizeWidth:768,resizeHeight:384,resizeQuality:'high',premultiplyAlpha:'none',
        colorSpaceConversion:'none',imageOrientation:'flipY',
    });
    assert.equal(bitmapOptions(view.buffer,2048).resizeWidth,undefined);
    assert.equal(bitmapOptions(new ArrayBuffer(3),768).resizeWidth,undefined);
});

test('returning to a recent area reuses the cast, with six models and two pending loads at most',()=>{
    const actors = Array.from({length:9},(_,id)=>({id}));
    const loads=[],released=[];
    let time=0;
    function visit(area) {
        for (const a of actors) a.range = Math.floor(a.id/3)===area ? a.id : 100+a.id;
        streamResidents([...actors].sort((a,b)=>a.range-b.range),++time,
            a=>{loads.push(a.id);a.loading=true;},a=>{released.push(a.id);a.ready=false;});
        assert.ok(actors.filter(a=>a.loading).length<=2);
        assert.ok(actors.filter(a=>a.ready || a.loading).length<=6);
    }
    function finish() {
        for (const a of actors) if (a.loading) Object.assign(a,{loading:false,ready:true});
    }
    visit(0); visit(0);
    assert.deepEqual(loads,[0,1]);
    finish(); visit(0); finish();
    visit(1); finish(); visit(1); finish(); visit(0);
    assert.deepEqual(loads,[0,1,2,3,4,5]);
    assert.deepEqual(released,[]);
    visit(2); finish(); visit(2); finish();
    assert.deepEqual(released.sort(),[3,4,5]);
});

test('GPU uploads share a frame budget and skip a stale or disposed actor',async t=>{
    const frames = new Map();
    let number=0;
    globalThis.requestAnimationFrame = fn=>{frames.set(++number,fn);return number;};
    globalThis.cancelAnimationFrame = id=>frames.delete(id);
    t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;});
    function frame(){
        const [[id,fn]] = frames;
        frames.delete(id);
        fn();
    }
    const sent = [];
    const queue = createUploadQueue({initTexture:texture=>sent.push(texture)});
    const texture = ()=>({isTexture:true,image:{width:1024,height:1024}});
    const model = {traverse:fn=>fn({material:{map:texture(),normalMap:texture()}})};
    const first = queue.upload(model,()=>true);
    const stale = queue.upload(model,()=>false);
    assert.equal(frames.size,1);
    frame();
    assert.equal(sent.length,1);
    frame();
    assert.equal(await first,true);
    frame();
    assert.equal(await stale,false);
    assert.equal(sent.length,2);
    const pending = queue.upload(model,()=>true);
    queue.dispose();
    assert.equal(await pending,false);
    assert.equal(frames.size,0);
});

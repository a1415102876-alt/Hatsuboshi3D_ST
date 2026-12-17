import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {indexMotionFiles} from '../library-client.js';
import {applyReadyBeat, createVisitPerformances, queueVisitBeat, selectVisitMotion, visitCues, visitMotionCatalog} from '../exploration-visit-motion.js';

const read = name => JSON.parse(readFileSync(new URL('../'+name+'.json',import.meta.url),'utf8'));
const config = read('library');
const packs = read('resource-manifest').status.packs;
const index = new Map(Object.entries(packs).map(([key,pack])=>[key,indexMotionFiles(pack.files || [])]));
const items = read('gakumas-motion-map').buckets.flatMap(bucket=>bucket.families.flatMap(family=>
    family.items.map(item=>({...item,key:item.stem,catalog:{bucket:bucket.id,family:family.id}}))));
const catalog = visitMotionCatalog(items,index);
const pick = (id,cue,sample=0) => selectVisitMotion({id,cue},catalog,config,index,{random:()=>sample});

test('every advertised gesture can play with its expression for both classroom actors', () => {
    for (const id of ['fktn','hmsz']) {
        for (const cue of Object.keys(visitCues)) {
            for (const sample of [0,.99]) {
                const result = pick(id,cue,sample);
                if (cue==='keep' || cue==='idle') {
                    assert.equal(result,null);
                    continue;
                }
                assert.ok(result?.body && result.face,id+' '+cue);
                assert.match(result.body.id,/^mot-all-chr-/);
                assert.doesNotMatch(result.body.id,/lesson|running|standup|enter|exit|walk|phone/);
                assert.ok(catalog.some(item=>item.body===result.body.id && [id,'cmmn'].includes(item.character)));
            }
        }
        assert.match(pick(id,'glad').body.id,new RegExp(id+'-glad'));
        assert.match(pick(id,'think').body.id,/think/);
        for (const cue of ['vo-idle','sit','exit','mot_all_chr_cmmn_walk-001_lp_b.vmd']) {
            assert.equal(pick(id,cue).body.id,pick(id,'talk').body.id);
        }
    }
});

test('one variant per prefetched line, including when an old load finishes out of order', async () => {
    const loads = [];
    const motions = createVisitPerformances(
        line=>({body:{id:line.cue}}),
        (item,seated)=>new Promise(resolve=>loads.push({item,seated,resolve})),
    );
    const first = {id:'fktn',cue:'think'};
    const second = {id:'fktn',cue:'ask'};
    const prepared = motions.prepare(first,true);
    assert.equal(motions.take(first,true),prepared);
    const current = motions.take(second,true);
    assert.equal(loads.length,2);
    assert.ok(loads.every(load=>load.seated));
    loads[1].resolve('question');
    await Promise.resolve();
    loads[0].resolve('previous');
    await Promise.resolve();
    assert.equal(prepared.clip,'previous');
    assert.equal(current.clip,'question');
});

test('a line prefetched before sitting retains its variant but plays seated', async () => {
    let variants = 0;
    const motions = createVisitPerformances(
        ()=>({body:{id:++variants}}),
        async (item,seated)=>[item.body.id,seated],
    );
    const line = {id:'fktn',cue:'ask'};
    const standing = motions.prepare(line,false);
    const pose = {mode:'look'};
    queueVisitBeat(pose,motions,line);
    await Promise.resolve();
    applyReadyBeat(pose);
    assert.deepEqual(standing.clip,[1,false]);
    assert.deepEqual(pose.performance.clip,[1,true]);
    assert.equal(variants,1);
});

test('producer turns and keep retain each actor’s own performance until a replacement is ready', () => {
    const think = {clip:{name:'think'}}, nod = {clip:{name:'yes'}};
    const kotone = {performance:think, mode:'sit'}, misuzu = {performance:nod, mode:'idle'};
    const next = {clip:null};
    const motions = {take(line,seated) {
        assert.equal(line.cue,'ask');
        assert.ok(seated);
        return next;
    }};
    for (const actor of [kotone,misuzu]) {
        queueVisitBeat(actor,motions,null);
        queueVisitBeat(actor,motions,{cue:'keep'});
        applyReadyBeat(actor);
    }
    assert.equal(kotone.performance,think);
    assert.equal(misuzu.performance,nod);
    queueVisitBeat(kotone,motions,{cue:'ask'});
    applyReadyBeat(kotone);
    assert.equal(kotone.performance,think);
    next.clip = {name:'ask'};
    applyReadyBeat(kotone);
    assert.equal(kotone.performance,next);
    assert.equal(misuzu.performance,nod);
    queueVisitBeat(misuzu,motions,{cue:'idle'});
    assert.equal(misuzu.performance,null);
});

test('a skipped beat finishing during the producer turn cannot replace the held pose', () => {
    const previous = {clip:{name:'think'}}, skipped = {clip:null};
    const actor = {performance:previous};
    const motions = {take:()=>skipped};
    queueVisitBeat(actor,motions,{cue:'greet'});
    queueVisitBeat(actor,motions,null);
    skipped.clip = {name:'greet'};
    applyReadyBeat(actor);
    assert.equal(actor.performance,previous);
});

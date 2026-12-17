import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildSceneList, filterSceneList } from '../exploration-scene-list.js';

const sceneKeys = file => Object.keys(JSON.parse(readFileSync(new URL('../' + file, import.meta.url))).scenes);
const manifest = sceneKeys('resource-manifest.json');
const colliders = sceneKeys('scene-colliders.json');
const paths = JSON.parse(readFileSync(new URL('../exploration-local-stages.json',import.meta.url)));
const custom = Object.keys(paths).filter(id=>paths[id].startsWith('./output/custom-scenes/'));
const gate = 'env_3d_adv_toschool-00-00-noon';
const producerRoom = 'env_3d_adv_producerroom-00-00-noon';

test('catalog covers all manifest and collider IDs once in deterministic location order', () => {
    const list = buildSceneList(manifest);
    assert.equal(list.length, 143);
    assert.deepEqual(new Set(list.map(row => row.id)), new Set(manifest.map(path => path.split('/')[1])));
    assert.deepEqual(buildSceneList(Object.freeze([...manifest].reverse())), list);
    const complete = buildSceneList([...manifest, ...colliders, '', null, gate]);
    assert.equal(complete.length, 144 + custom.filter(id=>colliders.includes(id)).length);
    assert.equal(complete.find(row=>row.id===producerRoom)?.group,'生活');
    assert.deepEqual(new Set(complete.map(row => row.id)), new Set(colliders));
    assert.deepEqual([...new Set(complete.filter(row=>!custom.includes(row.id)).map(row => row.group))],
        ['校园', '练习', '生活', '演出']);
    for (const row of complete) {
        assert.match(row.name, /[\u4e00-\u9fff]/);
        assert.doesNotMatch(row.name, /未命名|env_3d_|清晨|白天|傍晚|夜晚/);
        assert.equal(row.family, row.id.replace(/-(morning|noon|evening|night)$/, ''));
        assert.deepEqual(filterSceneList(complete, row.id), [row]);
    }
});

test('the daytime gate comes first, followed by the courtyard and classrooms with adjacent time variants', () => {
    const list = buildSceneList(colliders);
    assert.equal(list[0].id, gate);
    assert.equal(list[0].name, '学园正门 · 上学路');
    assert.equal(list[0].time, '白天');
    const first = token => list.findIndex(row => row.id.includes(token));
    assert.ok(first('_courtyard-') > 0);
    assert.ok(first('_courtyard-') < first('_classroom-'));
    assert.ok(first('_classroom-') < first('_schoolroom-'));
    for (const family of new Set(list.map(row => row.family))) {
        const variants = list.filter(row => row.family === family);
        const start = list.indexOf(variants[0]);
        assert.deepEqual(list.slice(start, start + variants.length), variants);
        if (variants.some(row => row.id.endsWith('-noon'))) assert.equal(variants[0].time, '白天');
    }
    assert.deepEqual(filterSceneList(list,'home-classroom-00-00').map(row => row.time),
        ['白天','清晨','傍晚','夜晚']);
});

test('search combines aliases, short IDs, times, names and an optional group without mutating the list', () => {
    const list = Object.freeze(buildSceneList(manifest));
    assert.deepEqual(filterSceneList(list,''), list);
    for (const term of ['入口','上学路','校门','Gate','学园正门','3d-adv-toschool-00-00']) {
        assert.equal(filterSceneList(list,term,'校园')[0].id, gate);
    }
    assert.equal(filterSceneList(list,'教室 白天')[0].id, 'env_3d_adv_classroom-00-00-noon');
    assert.equal(filterSceneList(list,'  cLaSsRoOm   夜晚  ')[0].id, 'env_3d_adv_classroom-00-00-night');
    assert.equal(filterSceneList(list,'学园走廊夜晚')[0].id, 'env_3d_adv_corridor-00-00-night');
    assert.equal(filterSceneList(list,'NIA 试镜').length,4);
    assert.equal(filterSceneList(list,'中庭','校园').length,4);
    assert.equal(filterSceneList(list,'中庭','演出').length,3);
    assert.equal(filterSceneList(list,'后台走廊','演出').length,3);
    assert.deepEqual(filterSceneList(list,'入口','生活'), []);
    assert.ok(filterSceneList(list,'','练习').some(row => row.name.includes('声乐')));
});

test('custom rooms use their own scene paths and appear alongside local stages', () => {
    const list = buildSceneList([...manifest, ...Object.keys(paths)]);
    assert.equal(list.length,177+custom.length);
    assert.equal(filterSceneList(list,'制作人的房间','生活')[0].id,producerRoom);
    for (const id of custom) {
        assert.equal(paths[id], './output/custom-scenes/'+id+'/scene.json');
        assert.equal(filterSceneList(list,id)[0].id,id);
    }
});

test('additional local concert exports have searchable performer names and actual three-digit numbers', () => {
    const extra = Object.keys(paths).filter(id=>!custom.includes(id));
    assert.equal(extra.length,34);
    for (const id of extra) assert.match(paths[id],/^\.\/output\/gakumas-live\/[\w-]+\/[\w-]+\/scene\.json$/);
    const list = buildSceneList([...manifest, ...extra]);
    assert.equal(list.length,177);
    for (const id of extra) {
        const row = list.find(item => item.id === id);
        assert.equal(row.group,'演出');
        assert.ok(row.name.endsWith(' · ' + id.match(/(\d{3})-00-/)[1]));
        assert.doesNotMatch(row.name,/未命名|env_3d_/);
    }
    assert.deepEqual(filterSceneList(list,'琴音','演出').map(row => row.name),
        ['藤田琴音的演出舞台 · 001','藤田琴音的演出舞台 · 004']);
    assert.equal(filterSceneList(list,'ALL-014 夜晚')[0].name, '公演舞台 · 014');
    assert.equal(filterSceneList(list,'unit005')[0].name, '组合演出舞台 · 005');
    assert.equal(filterSceneList(list,'清夏 004')[0].id, 'env_3d_live_ssmk004-00-noon');
    assert.equal(filterSceneList(list,'佑芽的演出舞台 · 场景 2')[0].id, 'env_3d_live_hume004-00-noon');
});

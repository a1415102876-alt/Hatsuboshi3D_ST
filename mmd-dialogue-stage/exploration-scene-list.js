import { BEAT_BACKGROUND_LABELS } from './beat-background-labels.js';
import { SCENE_IDOLS } from './scene-protocol.js';

// Keep the physical locations together across ADV, home and produce layouts.
// A concert using the same background belongs with the other performance sets.
const places = {
    校园: ['toschool', 'toschoolop', 'courtyard', 'classroom', 'schoolroom', 'corridor',
        'sharedspace', 'councilroom', 'consultingroom', 'rooftop', 'schoolgarden', 'ground', 'hallexterior'],
    练习: ['danceroom', 'vocalroom', 'visualroom', 'trainingroom', 'studio'],
    生活: ['producerroom', 'dormterrace', 'dormitory', 'riverbed', 'hotspring', 'dressroom'],
    演出: ['audition', 'waitingroom', 'hallway', 'offstage', 'seats', 'ceremony', 'hifstage',
        'unitstage', 'all001', 'jsna001', 'live', 'gasha'],
};
const order = new Map();
for (const [group, keys] of Object.entries(places)) {
    for (const key of keys) order.set(key, { group, rank:order.size });
}

const aliases = {
    toschool: '学园入口 校门 正门 大门 校门口 通学路 坡道 gate entrance schoolgate',
    toschoolop: '学园入口 校门 正门 大门 通学路 gate entrance opening',
    courtyard: '庭院 中庭长椅',
    classroom: '教室 课室 制作人教室',
    schoolroom: '班级课室 偶像科教室 classroom',
    corridor: '校舍走廊 过道 hallway',
    hallway: '后台走廊 后台通道 backstage',
    consultingroom: '医务室 infirmary',
    councilroom: '学生会 studentcouncil',
    rooftop: '屋顶 楼顶',
    ground: '运动场 田径场 playground',
    sharedspace: '公共区 共享空间',
    hallexterior: '礼堂外 广场 auditorium',
    danceroom: '舞蹈练习室 舞蹈教室 舞室',
    vocalroom: '声乐练习室 声乐教室 练歌房',
    visualroom: '表现力教室 视觉课',
    trainingroom: '训练房 健身房 gym',
    producerroom: '制作人 制作人房间 制作人的房间 公寓 卧室 厨房 浴室 洗手间 淋浴间 producer',
    dormterrace: '宿舍门口 露台',
    riverbed: '河边 河堤',
    hotspring: '温泉 onsen',
    dressroom: '更衣室 换装室',
    waitingroom: '候场 休息室',
    offstage: '后台 backstage',
    audition: '选拔 试镜',
    seats: '看台 观众席 audience',
    studio: '摄影室 影棚',
};
const times = {
    noon: ['白天', '中午 正午 日间 daytime'],
    morning: ['清晨', '早晨 早上'],
    evening: ['傍晚', '黄昏 夕阳 dusk sunset'],
    night: ['夜晚', '夜间 晚上'],
    other: ['特殊版本', '其他'],
};
const timeOrder = Object.keys(times);
const idolNames = new Map(Object.entries(SCENE_IDOLS).map(([name, id]) => [id, name]));

function sceneName(family, label) {
    if (family === 'env_3d_adv_toschool-00-00') return '学园正门 · 上学路';
    // Numbered performances share names. Use the actual performance number
    // instead of the ordinal of a particular export (e.g. 001 and 004).
    const live = family.match(/^env_3d_live_([a-z]+)(\d{3})-00$/);
    if (live) {
        const [, key, number] = live;
        const idol = idolNames.get(key);
        const title = key === 'all' ? '公演舞台' : key === 'unit' ? '组合演出舞台' : idol && `${idol}的演出舞台`;
        if (title) return `${title} · ${number}`;
    }
    return label || `未命名场景 · ${family.slice('env_3d_'.length)}`;
}

const fold = text => text.normalize('NFKC').toLowerCase().replace(/[._·-]/g, '');

/** Accept scene IDs or the scene.json keys used by resource-manifest.json. */
export function buildSceneList(ids) {
    const seen = new Set();
    const rows = [];
    for (const value of ids) {
        if (typeof value !== 'string') continue;
        const id = value.trim().replace(/^scenes\/(.+)\/scene\.json$/, '$1');
        const parts = id.match(/^env_3d_([a-z]+)_([a-z0-9]+)(?:-\d+)+(?:-[a-z]+)?$/);
        if (!parts || seen.has(id)) continue;
        seen.add(id);
        const [, mode, place] = parts;
        const suffix = id.slice(id.lastIndexOf('-') + 1);
        const family = Object.hasOwn(times, suffix) ? id.slice(0, -suffix.length - 1) : id;
        const [time, timeAlias] = times[suffix] || ['未指定', ''];
        const key = mode === 'live' || mode === 'gasha' ? mode : place;
        const {group, rank} = order.get(key) || {group:'其他', rank:order.size};
        const label = BEAT_BACKGROUND_LABELS[family];
        const name = sceneName(family, label);
        const search = fold([id, name, label, group, time, timeAlias, aliases[place], name + time].join(' '));
        rows.push({id, family, name, time, group, search, rank, timeRank:timeOrder.indexOf(suffix)});
    }
    return rows.sort((a, b) => a.rank - b.rank || a.family.localeCompare(b.family, 'en')
        || a.timeRank - b.timeRank || a.id.localeCompare(b.id, 'en'));
}

/** All words must match, in any order. Filtering preserves the location order. */
export function filterSceneList(list, query = '', group = '') {
    const words = fold(String(query ?? '')).split(/\s+/).filter(Boolean);
    return list.filter(row => (!group || row.group === group) && words.every(word => row.search.includes(word)));
}

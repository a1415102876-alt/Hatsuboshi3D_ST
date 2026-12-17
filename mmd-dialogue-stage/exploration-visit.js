// A visit has its own short-lived clock. Only a completed player exchange
// advances it. Preparing a script never implies that it was performed.
export const START = 16 * 60;
export const LAST_SEEN = START - 20;
export const TURN = 5;
export const SEARCH_AFTER = 35;
export const names = { player:'制作人', fktn:'藤田琴音', hmsz:'秦谷美铃', narrator:'教室' };
export const greeting = affection => affection >= 100 ? 'run' : affection >= 40 ? 'walk' : 'seated';
export const clock = minutes => [Math.floor(minutes / 60) % 24, minutes % 60]
    .map(n => String(n).padStart(2, '0')).join(':');

export function visitAudience(together, requested) {
    if (!together) return 'fktn';
    return requested === 'fktn' || requested === 'hmsz' ? requested : 'both';
}

// A group may only recall shared exchanges. A solo conversation may also
// recall its own private turns. Legacy visits had one switch at Misuzu's entry.
export function visibleVisitHistory(history, audience, together) {
    const visible = [];
    let legacy = 'fktn';
    for (const turn of Array.isArray(history) ? history : []) {
        if (!turn) continue;
        if (!turn.audience && turn.id === 'hmsz') legacy = 'both';
        const heardBy = turn.audience || legacy;
        if (heardBy === audience || (together && heardBy === 'both')) {
            visible.push(turn.audience ? turn : {...turn, audience:heardBy});
        }
    }
    return visible;
}

const courtyardTopics = {
    breeze:'中庭这阵风真舒服。',
    snack:'现在最想吃什么点心？',
    song:'这种时候适合唱什么歌？',
    photo:'要在这里拍张照吗？',
};

function starterOptions({location, together, audience}) {
    if (location === 'courtyard') {
        const {breeze, snack, song, photo} = courtyardTopics;
        if (audience === 'hmsz') return [breeze, song];
        if (audience === 'fktn') return [photo, snack];
        return [song, photo, breeze];
    }
    if (!together) return ['刚才在看什么？','今天的打工结束了？'];
    if (audience === 'hmsz') return ['美铃，今天练习得顺利吗？','要一起休息一会儿吗？'];
    if (audience === 'fktn') return ['琴音，最近在练什么？','要不要休息一下？'];
    return ['美铃，来一起聊吧。','美铃，今天练习得顺利吗？'];
}

// An explicit offline rehearsal uses the same presentation and timing as AI.
function rehearsal({location, kind, together, audience, affection, minutes, text}) {
    const k = (text, cue, face='happy', to='player') => ({id:'fktn', text, cue, face, to});
    const m = (text, cue, to='player') => ({id:'hmsz', text, cue, face:'neutral', to});
    if (location === 'courtyard') {
        const {breeze, snack, song, photo} = courtyardTopics;
        const forAudience = (kotone, misuzu, group) => audience === 'both' ? group : [audience === 'fktn' ? kotone : misuzu];
        if (text.includes('点心')) return {
            lines:forAudience(k('奶油面包！第二个半价的话就更好啦。','glad'), m('一小块戚风蛋糕吧。制作人，要分一半吗？','ask'),
                [k('奶油面包！可惜要买两个才有折扣。','think'), m('那我也要一个。琴音，这样就够了吧？','yes','fktn')]),
            options:[song, breeze],
        };
        if (text.includes('歌')) return {
            lines:forAudience(k('副歌一响，大家就忍不住跟着拍手的那种！','glad'), m('想唱一首慢歌。树叶沙沙响，正好当伴奏。','talk'),
                [m('想唱一首二重唱。琴音，和我一起吗？','ask','fktn'), k('好呀！那高音交给我！','doya','happy','hmsz')]),
            options:[photo, snack],
        };
        if (text.includes('拍')) return {
            lines:forAudience(k('给我三秒钟！我找找哪个角度最可爱。','doya'), m('好呀。制作人也一起入镜吧，我想留一张合照。','glad'),
                [k('等一下，笑得再可爱一点……这样？','ask','happy','all'), m('琴音，刚才笑出来的那一下就很好看。','glad','fktn')]),
            options:[breeze, song],
        };
        return {
            lines:forAudience(k('是很舒服啦。可是我好不容易弄好的刘海呀……','odoroku','surprised'), m('嗯。再吹一会儿，我可能就要睡着了。','anshin'),
                [k('哇！我的刘海又被吹乱了！','odoroku','surprised','all'), m('琴音，往我这边靠一点吧。这里风小些。','talk','fktn')]),
            options:[snack, photo],
        };
    }
    if (kind === 'opening') return {
        lines:[affection >= 100 ? k('制作人！真的来啦！我刚刚还在想，要不要给你发消息呢。','glad')
            : affection >= 40 ? k('啊，制作人。今天也辛苦啦！','ojigi')
            : k('咦？制作人找我有事吗？','ask','neutral')],
        options:starterOptions({together}),
    };
    if (kind === 'arrival') return {
        lines:[m('……找到你了，制作人。','anshin'), k('啊，美铃！你在找制作人？','odoroku','surprised','hmsz'),
            m('嗯。说好只来教室一小会儿的。我还以为，制作人在路上迷路了呢。','yes','fktn')],
        options:['抱歉，让你久等了。','美铃，来一起聊吧。'],
    };
    if (together && audience !== 'both') {
        const kotone = audience === 'fktn';
        if (text.includes('休息')) return {
            lines:[kotone ? k('那就五分钟。说好了，时间一到可要叫我哦。','anshin')
                : m('好呀。制作人也坐一会儿吧，今天一直在忙呢。','glad')],
            options:['待会儿想练什么？','等歇好了，唱一遍给我听吧。'],
        };
        if (text.includes('一遍')) return {
            lines:[kotone ? k('这次我可没抢拍吧？嘿嘿，刚才那句唱得还不错嘛。','doya')
                : m('……最后一个音，我多留了一拍。制作人喜欢这样收尾吗？','ask')],
            options:['听起来很自然，休息一下吧。','接下来想练哪一段？'],
        };
        return {
            lines:[kotone ? k('副歌前那句特别快，一紧张就容易抢拍。我在试着听鼓点。','think','neutral')
                : m('我在找换气的位置。副歌前稍微停一下，下一句就能唱得更轻。','talk')],
            options:['唱一遍给我听吧。','先休息一会儿吧。'],
        };
    }
    if (together) {
        if (text.includes('抱歉')) return {
            lines:[m('下次要是晚了，给我发个消息就好。我会等的。','talk'), k('哎呀，原来你们还有约。那我也收拾一下东西。','talk','happy','all')],
            options:['我们三个一起走吧。','美铃，今天练习得顺利吗？'],
        };
        if (text.includes('练习')) return {
            lines:[m('我把昨天那一段又唱了几次。想让制作人听听。','talk'),k('现场版？那我能不能也听一下？','ask','happy','hmsz')],
            options:['当然，大家一起听。','去声乐教室怎么样？'],
        };
        if (text.includes('一起走') || text.includes('声乐')) return {
            lines:[k('那就说好啦！我可得赶在打工之前回来。','glad','happy','all'),m('好。这一次，我就跟在制作人身边。','yes')],
            options:['出发前再休息一下吧。','琴音，明天也来练习吗？'],
        };
        return {
            lines:[k('美铃也过来坐吧，正好我有件事想问你。','ask','happy','hmsz'),m('嗯。能和你们一起聊一会儿，我也很开心。','glad','all')],
            options:['美铃，今天练习得顺利吗？','等会儿我们三个一起走吧。'],
        };
    }
    if (!minutes) return {
        lines:[k(text.includes('打工') ? '今天是晚班。我在看明天的排班表，结果看到一条试镜消息。'
            : '在看新发来的试镜通知。你看，报名截止日期就是明天！','talk')],
        options:['想去试试吗？','和打工时间冲突了？'],
    };
    if (minutes === TURN) return {
        lines:[text.includes('打工') ? k('差一点！我把班换了一下。好不容易有这个机会，当然要去呀！','doya','neutral')
            : k('当然！其实自我介绍都准备好了。就是不知道听起来会不会太刻意……','think','neutral')],
        options:['那就先说给我听听。','做你自己就很好。'],
    };
    return {
        lines:[text.includes('自己') ? k('说得轻松……不过，听你这么一说，心里好像踏实一点了。','tereru')
            : k('咳咳，那我开始了哦。初次见面，我是初星学园的藤田琴音！','greet')],
        options:[],
    };
}

export function createVisit({chat, location = 'classroom', affection = 100, live = false, render, prepare = () => {}}) {
    const life = new AbortController();
    const courtyard = location === 'courtyard';
    const state = {location, affection, live, phase:courtyard ? 'explore' : 'greeting',
        together:courtyard, audience:courtyard ? 'both' : 'fktn', minutes:0, history:[], timings:[],
        line:null, options:[], waitingFor:'', pendingText:'', error:'', arrivalReady:false};
    let started = false, current, ahead, lastOptions = [], activity = '';
    const away = () => courtyard ? 0 : START + state.minutes - LAST_SEEN;
    function notify() {
        if (!life.signal.aborted) render({...state, away:away(), time:clock(START+state.minutes)});
    }
    function request(kind, text = '', offline = !state.live) {
        const abort = new AbortController();
        const item = {kind, text, abort, offline, next:0, start:performance.now()};
        const input = {location, kind, text, affection, signal:abort.signal, together:state.together,
            audience:kind === 'arrival' ? 'both' : state.audience,
            activity:kind==='reply' ? activity : '',
            minutes:kind === 'arrival' ? LAST_SEEN + SEARCH_AFTER - START : state.minutes,
            history:kind === 'reply' ? visibleVisitHistory(state.history, state.audience, state.together) : []};
        const task = offline ? Promise.resolve(rehearsal(input)) : chat.generate(input);
        task.then(result => {
            if (life.signal.aborted || abort.signal.aborted) return;
            item.result = result;
            item.ready = performance.now();
            if (kind === 'arrival') state.arrivalReady = true;
            prepare(result.lines);
            if (item === current && state.phase === 'waiting') present();
            else notify();
        }, error => {
            if (life.signal.aborted || abort.signal.aborted) return;
            item.error = error?.message || '对话请求失败，请重试。';
            if (item === current && state.phase === 'waiting') present();
        });
        return item;
    }
    function present() {
        current.needed ??= performance.now();
        state.waitingFor = current.kind;
        state.error = current.error || '';
        if (!current.result) {
            state.phase = state.error ? 'error' : 'waiting';
            return notify();
        }
        if (!current.next) {
            activity='';
            if (!current.offline) state.timings.push({
                kind:current.kind, duration:current.ready-current.start, wait:Math.max(0,current.ready-current.needed),
            });
            if (current.text) state.history.push({id:'player', text:current.text, audience:state.audience});
        }
        const line = current.result.lines[current.next++];
        state.history.push({...line, audience:state.audience});
        state.line = line;
        state.pendingText = '';
        state.phase = 'line';
        notify();
    }
    function arrivalDue() {
        return !state.together && away()>=SEARCH_AFTER;
    }
    function enterMisuzu() {
        current = ahead || request('arrival');
        ahead = null;
        state.phase = 'entering';
        state.line = null;
        notify();
    }
    function finishLines() {
        // Both Next and Leave can finish a reply. Don't charge for a partial
        // exchange or offer choices that rely on lines the player skipped.
        if (current.next < current.result.lines.length) {
            lastOptions = [];
            return;
        }
        if (current.kind === 'reply') state.minutes += TURN;
        lastOptions = current.result.options || [];
    }
    function offerReplies() {
        if (arrivalDue()) return enterMisuzu();
        if (!state.together && !ahead && away()+TURN>=SEARCH_AFTER) ahead = request('arrival');
        // Courtyard visits start with the player speaking. Offline visits
        // also need choices when an interrupted exchange has no follow-up.
        if ((!state.live || courtyard) && !lastOptions.length) {
            lastOptions = starterOptions(state);
        }
        state.options = lastOptions;
        state.phase = 'choice';
        notify();
    }
    function next() {
        if (state.phase !== 'line') return;
        if (current.next < current.result.lines.length) return present();
        finishLines();
        offerReplies();
    }
    function send(value) {
        const text = String(value || '').trim().slice(0,500);
        if (state.phase !== 'choice' || !text) return;
        state.options = [];
        state.pendingText = text;
        state.line = null;
        current = request('reply', text);
        present();
    }
    function retry(offline = false) {
        if (!['error','waiting'].includes(state.phase)) return;
        current.abort.abort();
        if (offline) {
            state.live = false;
            ahead?.abort.abort();
            ahead = null;
            state.arrivalReady = false;
        }
        current = request(current.kind, current.text);
        present();
    }
    function leave() {
        if (!['line','choice','waiting','error'].includes(state.phase)) return;
        if (state.phase==='line') finishLines();
        else if (state.phase!=='choice' && current.kind!=='reply') lastOptions = [];
        current?.abort.abort();
        if (ahead && !ahead.result) {
            ahead.abort.abort();
            ahead = null;
        }
        Object.assign(state,{phase:'explore',line:null,options:[],pendingText:'',error:'',waitingFor:''});
        notify();
    }
    function resume(audience, previousActivity='') {
        // A due arrival must not pull the player back into a closed dialogue.
        if (!started || state.phase !== 'explore') return;
        activity=previousActivity;
        const next = visitAudience(state.together, audience);
        if (next !== state.audience) {
            state.audience = next;
            lastOptions = starterOptions(state);
        }
        offerReplies();
    }
    return {
        start() {
            if (started || life.signal.aborted) return;
            started = true;
            if (!courtyard) current = request('opening');
            notify();
        },
        arrived() {
            if (state.phase === 'entering') {
                state.together = true;
                state.audience = 'both';
                lastOptions = [];
            }
            else if (state.phase !== 'greeting') return;
            present();
        },
        next, send, retry, leave, resume,
        dispose() {
            life.abort();
            current?.abort.abort();
            ahead?.abort.abort();
        },
    };
}

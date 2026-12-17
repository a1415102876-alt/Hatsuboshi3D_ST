import { applyFishTtsSettings, resolveFishTtsSettings } from './free-chat-tts.js';
import { createVisitChat } from './exploration-visit-chat.js';
import { bindVisitSettings } from './exploration-visit-settings.js';
import { visitCues } from './exploration-visit-motion.js';
import { loadRoom } from './exploration-visit-room.js';
import { createVisit, names, START, clock } from './exploration-visit.js';

const $ = id => document.getElementById(id);
const outside=new URLSearchParams(location.search).get('scene')==='courtyard';
const sceneName=outside ? 'courtyard' : 'classroom';
if (outside) {
    document.title='学园中庭 · 初星日常';
    $('title').textContent='放学后的中庭';
    $('intro').textContent='琴音在长椅上看手机，美铃也在附近。走近她们，按 E 搭话，或沿着水池和舞台散散步。';
    $('place').textContent='学园中庭';
    $('view').setAttribute('aria-label','学园中庭。拖动环视，WASD 移动，Shift 快跑，靠近后按 E 交谈。');
    $('effects').closest('label').hidden=true;
    $('controls').textContent='WASD 移动 · Shift 快跑 · 拖动环视 · E 搭话';
    $('switchScene').textContent='回制作人科教室 ↗';
    $('switchScene').href='./exploration-visit.html';
    $('enter').textContent='正在准备中庭…';
    for (const id of ['fktn','hmsz']) $(id).onclick=()=>room?.focus(id);
}
const movementHint = $('controls').textContent;
const tts = globalThis.HatsuFishTts;
let room, visit, state, line, speakerTimer, session, serial=0;
let source='saved', override=null, voice=resolveFishTtsSettings().enabled;
let effects=true, audio;
const chat=createVisitChat({getOverride:()=>override,useFast:()=>source==='fast'});
const voiceLines = new WeakMap();
const drafts = new Map();
const isLive = () => source!=='local' && chat.ready();

// A brief sliding-door cue before the newcomer crosses the player's view.
function doorSound() {
    if (!effects || !window.AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state==='suspended') void audio.resume().catch(()=>{});
    const buffer=audio.createBuffer(1,Math.ceil(audio.sampleRate*.65),audio.sampleRate);
    const samples=buffer.getChannelData(0);
    let rumble=0;
    for (let i=0;i<samples.length;i++) {
        const t=i/audio.sampleRate;
        rumble=.93*rumble+.07*(2*Math.random()-1);
        const latch=Math.exp(-60*t), stop=t<.48?0:Math.exp(-36*(t-.48));
        samples[i]=rumble*(.22*Math.sin(Math.PI*Math.min(1,t/.5))+.48*latch+.55*stop)
            + Math.sin(2*Math.PI*164*t)*(.095*latch+.08*stop);
    }
    const sound=audio.createBufferSource();
    sound.buffer=buffer;
    sound.connect(audio.destination);
    sound.start();
}

function refresh() {
    $('connection').textContent = (isLive()
        ? (override ? '自定义 AI' : source==='fast' ? '快速 API' : '播放器 AI') + (outside?' · 回应时生成':' · 进门即开始生成')
        : '本地剧本 · 接入 AI') + '  ›';
}
function stopVoice() {
    clearTimeout(speakerTimer);
    tts.stopPlayback();
    room?.speak('');
    line=null;
}
function voiceItem(item) {
    if (voiceLines.get(item)?.session!==session) voiceLines.set(item,{
        session, id:String(++serial),speaker:names[item.id],text:item.tts,
    });
    return voiceLines.get(item);
}
function speak(item) {
    if (line===item) return;
    stopVoice();
    line=item;
    if (!item || item.id==='narrator') return;
    const animate=()=>{ if (line===item) room.speak(item.id,item.face); };
    const finish=()=>{ if (line===item) room.speak(''); };
    animate();
    speakerTimer=setTimeout(finish,Math.min(6500,700+item.text.length*122));
    if (voice && item.tts) void tts.playPrepared({...voiceItem(item),isCurrent:()=>line===item,
        onAudio:()=>{clearTimeout(speakerTimer);animate();},onPlaybackEnd:finish}).catch(finish);
}
function prepare(lines) {
    room.prepare(lines);
    if (voice) for (const item of lines.slice(0,2)) {
        if (item.tts) void tts.prepare(voiceItem(item));
    }
}
function showSetup() {
    visit?.dispose();
    visit=state=null;
    stopVoice();
    tts.cancel();
    room?.reset();
    $('clock').textContent=clock(START);
    $('company').textContent='担当 · 秦谷美铃';
    $('start').hidden=false;
    $('hud').hidden=true;
    drafts.clear();
    $('message').value='';
    for (const key of ['focus','history','reset']) $(key).hidden=true;
    refresh();
}
function showGuide(id,distance,bearing) {
    const button=$(id), value=distance.toFixed(1)+' m';
    if (button.lastElementChild.textContent!==value) button.lastElementChild.textContent=value;
    button.firstElementChild.style.transform='rotate('+bearing+'rad)';
}
function showContact(audience) {
    $('interact').hidden=!audience;
    $('talkLabel').textContent=audience==='both' ? '一起交谈' : audience==='hmsz' ? '和美铃交谈' : '和琴音交谈';
    $('controls').textContent=!outside && state?.phase==='explore' && !audience
        ? '靠近偶像后按 E 交谈　·　F 对准人物' : movementHint;
}
function showAside(line,x,y) {
    const bubble=$('aside');
    bubble.hidden=!line;
    if (!line) return;
    if (bubble.dataset.actor!==line.id || bubble.textContent!==line.text) {
        bubble.dataset.actor=line.id;
        bubble.textContent=line.text;
    }
    const half=bubble.offsetWidth/2;
    const anchor=innerWidth*x/100;
    const center=Math.max(half+8,Math.min(innerWidth-half-8,anchor));
    bubble.style.left=center+'px';
    bubble.style.setProperty('--tail',Math.max(16,Math.min(2*half-16,half+anchor-center))+'px');
    // At close range the projected head can be above the HUD. Use the
    // space above the interaction prompt instead of covering the face.
    bubble.style.top=y*innerHeight/100<bubble.offsetHeight+64 ? 'calc(100% - 124px)' : y+'%';
}
function leave() {
    if (!visit) return;
    if (state.phase==='waiting' || state.phase==='error') $('message').value=state.pendingText;
    visit.leave();
}
function interact() {
    if (state?.phase!=='explore') return;
    const audience=room.nearby();
    if (!audience) return;
    session=tts.beginSession();
    visit.resume(audience,room.activity(audience));
}
function render(s) {
    const first=s.phase!==state?.phase || s.line!==state?.line;
    if (state && state.audience!==s.audience) {
        drafts.set(state.audience,$('message').value);
        $('message').value=drafts.get(s.audience) || '';
    }
    state=s;
    room.setState(s);
    $('clock').textContent=s.time;
    const solo=s.together && s.phase!=='explore' && s.audience!=='both';
    $('company').textContent=solo ? (s.audience==='fktn' ? '与琴音交谈' : '与美铃交谈')
        : s.together ? '琴音 · 美铃' : '与美铃分开 '+s.away+' 分钟';
    if (!first) return;
    const pending=s.phase==='waiting'||s.phase==='error';
    const choice=s.phase==='choice';
    const intro=s.phase==='greeting'||s.phase==='entering';
    const exploring=s.phase==='explore';
    $('guide').hidden=!outside || !exploring;
    $('controls').hidden=!(intro || exploring);
    $('panel').hidden=intro || exploring;
    showContact(exploring && room.nearby());
    if (s.phase==='entering') doorSound();
    $('notice').textContent=s.phase==='entering'?'教室门被轻轻拉开了。':'';
    $('actions').hidden=!choice;
    $('pending').hidden=!pending;
    $('next').hidden=s.phase!=='line';
    $('retry').hidden=s.phase!=='error';
    $('reply').hidden=!s.live;
    $('choices').replaceChildren();
    if (exploring) {
        document.activeElement?.blur();
        stopVoice();
        tts.cancel();
        return;
    }
    speak(s.line);
    if (intro) return;
    $('speech').dataset.actor=s.line?.id || '';
    $('speaker').textContent=s.phase==='error' ? 'AI 对话' : s.line ? speakerName(s.line.id) : s.pendingText || choice ? '制作人':$('place').textContent;
    $('text').textContent=s.error || s.line?.text || s.pendingText || (choice ? '想聊点什么？' : '正在准备对话…');
    const status=s.live ? 'AI' : '本地剧本';
    $('hint').textContent=pending ? (s.phase==='error'?'生成失败，检查对话设置':'正在生成…')
        : status+(choice?'　·　回应一次 +5 分钟':'');
    if (choice) {
        for (const text of s.options) {
            const button=document.createElement('button');
            button.textContent=text;
            button.onclick=()=>send(text);
            $('choices').append(button);
        }
        if (!s.options.length && s.live) $('message').focus();
    }
}
function send(text) {
    if (!text.trim()) return;
    $('message').blur();
    $('message').value='';
    visit.send(text);
}
function speakerName(id) {
    return outside && id==='narrator' ? '中庭' : names[id];
}
$('enter').onclick=()=>{
    if (!room || visit) return;
    const affection=Number(document.querySelector('[name=affection]:checked').value);
    $('start').hidden=true;
    $('hud').hidden=false;
    for (const key of ['focus','history','reset']) $(key).hidden=false;
    const live=isLive();
    applyFishTtsSettings({...resolveFishTtsSettings(),enabled:voice && live},{
        onError:()=>{$('hint').textContent='语音不可用，继续显示字幕';},
    });
    session=tts.beginSession();
    if (!outside) doorSound();
    visit=createVisit({chat,affection,live,render,prepare,location:sceneName});
    room.enter(affection);
    visit.start();
};
bindVisitSettings(
    ()=>({source,override,voice,effects,playing:!!visit,location:sceneName}),
    settings=>{
        ({source,override,voice,effects}=settings);
        showSetup();
    },
);
$('history').onclick=()=>{
    const timing = ({kind,duration,wait})=>{
        const title=kind==='opening'?'琴音开场':'美铃入场';
        return title+'生成 '+(duration/1000).toFixed(1)+' 秒，走近后等候 '+(wait/1000).toFixed(1)+' 秒';
    };
    $('timings').innerText=state.timings.filter(t=>t.kind!=='reply').map(timing).join('\n');
    $('lines').replaceChildren(...state.history.map(turn=>{
        const p=document.createElement('p'), b=document.createElement('b');
        const to=turn.id==='player' ? turn.audience : turn.to;
        const listener=to==='all' || to==='both' ? '大家' : names[to];
        const motion=listener && visitCues[turn.cue];
        b.textContent=speakerName(turn.id)+(listener ? ' → '+listener : '')+(motion ? '　·　'+motion+' ('+turn.cue+')' : '');
        p.append(b,turn.text);
        return p;
    }));
    if (!$('lines').children.length) $('lines').textContent='还没有对话。';
    $('log').showModal();
};
$('reply').onsubmit=e=>{e.preventDefault();send($('message').value);};
$('next').onclick=()=>visit?.next();
$('leave').onclick=leave;
$('interact').onclick=interact;
$('retry').onclick=()=>visit?.retry();
$('fallback').onclick=()=>visit?.retry(true);
$('focus').onclick=()=>room.focus();
$('reset').onclick=showSetup;
window.addEventListener('focus',refresh);
window.addEventListener('keydown',e=>{
    if (e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.code==='Escape') return leave();
    if (e.code==='KeyE' && state?.phase==='explore') return interact();
    if (e.target.matches('input,select,button')) return;
    if (e.code==='Space' && state?.phase==='line') {
        e.preventDefault();
        visit.next();
    }
});
window.addEventListener('pagehide',e=>{ if (!e.persisted) {visit?.dispose();tts.cancel();} });
refresh();
try {
    room=await loadRoom($('view'),text=>{$('enter').textContent=text;},()=>visit?.arrived(),
        text=>{$('notice').textContent=text;},showContact,showAside,{location:sceneName,onGuide:showGuide});
    $('enter').disabled=false;
    $('enter').textContent=outside?'进入中庭':'推门进入';
} catch (error) {
    console.error('场景加载失败',error);
    $('enter').textContent='加载失败 · 点击重试';
    $('enter').disabled=false;
    $('enter').onclick=()=>location.reload();
    $('connection').textContent='请确认本地模型、场景和动作资源可用。';
}

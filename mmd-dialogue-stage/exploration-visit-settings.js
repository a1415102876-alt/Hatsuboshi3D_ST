import { createVisitChat, listVisitModels, visitApiBase } from './exploration-visit-chat.js';

const $ = id => document.getElementById(id);
const testHint = '发送一条简短的 Beat 测试，不带聊天记录。';

// Editing and testing the draft never changes an active conversation.
export function bindVisitSettings(read, apply) {
    let request, keyEndpoint;
    const source = $('source');
    const custom = () => source.value==='override';
    function feedback(text,status='') {
        $('testResult').textContent=text;
        $('testResult').dataset.status=status;
    }
    function cancel() {
        request?.abort();
        request=null;
        $('testConnection').textContent='测试连接';
        $('getModels').disabled=false;
    }
    function showPicker(show) {
        $('models').hidden=!show;
        $('model').hidden=show;
        $('modelLabel').htmlFor=show ? 'models' : 'model';
        $('getModels').textContent=show ? '手动填写' : '获取模型';
    }
    function changed(clearList=false) {
        cancel();
        feedback(testHint);
        if (clearList) {
            $('models').replaceChildren();
            showPicker(false);
        }
    }
    function draft() {
        if (!custom()) return null;
        return {baseUrl:visitApiBase($('endpoint').value),model:$('model').value.trim(),apiKey:$('secret').value.trim()};
    }
    function selectedChat(settings) {
        return createVisitChat({getOverride:()=>settings,useFast:()=>source.value==='fast'});
    }
    function validate(settings) {
        if (source.value==='local') return true;
        if (settings && (!settings.baseUrl || !settings.model)) {
            feedback('请填写有效的接口地址和模型名。','error');
            $(settings.baseUrl ? $('modelLabel').htmlFor : 'endpoint').focus();
            return false;
        }
        if (selectedChat(settings).ready()) return true;
        feedback('未找到可用配置，请选择自定义接口或本地剧本。','error');
        return false;
    }
    function selectSource() {
        changed(true);
        const local=source.value==='local';
        $('custom').hidden=!custom();
        for (const key of ['endpoint','model','secret']) $(key).disabled=!custom();
        $('connectionTest').hidden=local;
        const available=local || custom() || selectedChat(null).ready();
        $('savedInfo').textContent=local ? '使用本地剧本，不发送 AI 请求。'
            : custom() ? '' : !available ? '此浏览器地址下没有可用配置。请选择自定义接口或本地剧本。'
            : source.value==='fast' ? '全程使用沙盒中保存的快速模型。' : '使用当前浏览器中保存的播放器模型。';
        $('apply').disabled=$('testConnection').disabled=!available;
        const {location,playing}=read();
        const outdoor=location==='courtyard';
        $('applyInfo').textContent=playing ? '应用设置会结束本次对话，从'+(outdoor?'中庭长椅旁':'教室门口')+'重新开始。'
            : local ? '每轮对话经过 5 分钟。' : outdoor ? '在中庭选择回应或发送消息时才请求 AI。' : '应用后，推门进入教室即开始生成开场对话。';
    }
    $('settings').onclick=$('connection').onclick=()=>{
        const current=read();
        source.value=current.source==='saved' && !createVisitChat().ready() ? 'override' : current.source;
        $('voice').checked=current.voice;
        $('effects').checked=current.effects;
        $('endpoint').value=keyEndpoint=current.override?.baseUrl || '';
        $('model').value=current.override?.model || '';
        $('secret').value=current.override?.apiKey || '';
        $('apply').textContent=current.playing?'应用并重新开始':'应用设置';
        selectSource();
        $('prefs').showModal();
    };
    source.onchange=selectSource;
    $('endpoint').oninput=()=>{
        if (keyEndpoint && keyEndpoint!==visitApiBase($('endpoint').value)) {
            $('secret').value='';
            keyEndpoint='';
        }
        changed(true);
    };
    $('secret').oninput=()=>{ keyEndpoint=visitApiBase($('endpoint').value); changed(true); };
    $('model').oninput=()=>changed();
    $('models').onchange=()=>{ $('model').value=$('models').value; changed(); };
    async function check(list) {
        if (request) { changed(); return; }
        const settings=draft();
        if (!list && !validate(settings)) return;
        const controller=request=new AbortController();
        const {signal}=controller;
        const timer=list ? setTimeout(()=>controller.abort(),15000) : null;
        $('getModels').disabled=true;
        $('testConnection').textContent='取消';
        feedback(list ? '正在读取模型列表…' : '正在等待测试回复…');
        try {
            if (list) {
                const ids=await listVisitModels(settings,{signal});
                if (signal.aborted) return;
                const options=ids.map(id=>new Option(id,id));
                $('models').replaceChildren(new Option('选择可用模型',''),...options);
                if (!ids.includes($('model').value)) $('model').value=ids.length===1 ? ids[0] : '';
                $('models').value=$('model').value;
                showPicker(true);
                feedback('已找到 '+ids.length+' 个模型。选定后可测试连接。','success');
            } else {
                const result=await selectedChat(settings).testConnection({signal});
                if (!signal.aborted) feedback('连接成功，收到有效 Beat。用时 '+(result.elapsedMs/1000).toFixed(2)+' 秒。','success');
            }
        } catch (error) {
            if (request===controller) feedback(signal.aborted ? '读取超时，可以手动填写模型名。' : error.message,'error');
        } finally {
            clearTimeout(timer);
            if (request===controller) cancel();
        }
    }
    $('getModels').onclick=()=>{
        if ($('models').hidden) return check(true);
        changed(true);
        $('model').focus();
    };
    $('testConnection').onclick=()=>check(false);
    $('config').onsubmit=e=>{
        e.preventDefault();
        const override=draft();
        if (!validate(override)) return;
        cancel();
        $('prefs').close();
        apply({source:source.value,override,voice:$('voice').checked,effects:$('effects').checked});
    };
    $('prefs').onclose=()=>{ cancel(); $('secret').value=''; };
}

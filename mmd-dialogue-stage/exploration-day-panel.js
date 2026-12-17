const clock = minute => [Math.floor(minute/60),minute%60].map(v=>String(v).padStart(2,'0')).join(':');
const status = {
    planned:'待开始', traveling:'在路上', waiting:'等人中', active:'进行中', blocked:'有冲突',
    done:'已完成', missed:'已错过', interrupted:'提前结束', cancelled:'已取消', declined:'已婉拒',
};

function text(el,value) {
    if (el.textContent !== value) el.textContent = value;
}

// The timeline and news contain no controls. Patch them in place so the
// reader can keep scrolling through a long schedule while the clock runs.
function fill(list,items,render) {
    while (list.children.length > items.length) list.lastElementChild.remove();
    items.forEach((item,i) => {
        const row = list.children[i] || list.appendChild(document.createElement('li'));
        render(row,item);
    });
}

export function createDayPanel(container,{onAction,signal}) {
    container.innerHTML = `
        <div class="day-strip paper">
            <button class="day-open" data-action="open" aria-haspopup="dialog" aria-controls="dayDialog" title="学园日程 (T)">
                <span><small class="day-num"></small><b class="day-clock"></b></span>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18M8 14h1m4 0h3m-8 3h3"/></svg>日程
            </button>
            <button data-action="advance" data-step="15" title="快进 15 分钟">+15 分</button>
            <button data-action="pause" aria-pressed="false">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/><path d="M7 4v16l12-8Z"/></svg>
            </button>
        </div>
        <dialog id="dayDialog" aria-label="学园日程">
            <div class="day-head">
                <h2>学园日程</h2><span class="day-source"></span>
                <button data-action="close" aria-label="关闭日程" title="关闭 (Esc)" autofocus>
                    <svg viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg>
                </button>
            </div>
            <div class="day-controls">
                <div><span class="day-num"></span><b class="day-clock"></b><span class="day-location"></span></div>
                <div>
                    <button data-action="pause" aria-pressed="false"></button>
                    <button data-action="advance" data-step="5">+5 分</button>
                    <button data-action="advance" data-step="15">+15 分</button>
                    <button data-action="advance" data-step="30">+30 分</button>
                    <button data-action="tomorrow">次日</button>
                </div>
            </div>
            <div class="day-tabs">
                <button data-action="agenda" aria-pressed="true">安排与动态</button>
                <button data-action="people" aria-pressed="false">人物去向</button>
            </div>
            <div class="day-columns" data-page="agenda">
                <section class="day-agenda">
                    <h3>今日安排</h3>
                    <ol class="day-intents" data-empty="今天没有其他安排"></ol>
                    <h3>最近动态</h3>
                    <ol class="day-log" data-empty="还没有新动态"></ol>
                </section>
                <section class="day-people">
                    <h3>人物去向 <small></small></h3>
                    <ul data-empty="暂无人物"></ul>
                </section>
            </div>
            <div class="day-foot">
                <small>探索独立存档，不会改动自由沙盒。</small>
                <small role="status" hidden></small>
                <button data-action="demo">演示日程</button>
                <button data-action="import">导入沙盒副本</button>
            </div>
        </dialog>`;

    const get = selector => container.querySelector(selector);
    const dialog = get('dialog'), columns = get('.day-columns');
    const people = get('.day-people ul'), rows = new Map();
    const num = container.querySelectorAll('.day-num'), time = container.querySelectorAll('.day-clock');
    const pause = container.querySelectorAll('[data-action="pause"]');
    const notice = get('[role="status"]');
    let current, timer;

    function feedback(message) {
        clearTimeout(timer);
        notice.hidden = !message;
        notice.previousElementSibling.hidden = !!message;
        text(notice,message || '');
        if (message) timer = setTimeout(()=>feedback(),3200);
    }

    // Keep both action buttons attached when an invitation is accepted or
    // a traveller arrives. Rebuilding the list here loses keyboard focus.
    function showPeople(items) {
        const ids = new Set(items.map(p=>p.id));
        for (const [id,row] of rows) {
            if (ids.has(id)) continue;
            row.remove();
            rows.delete(id);
        }
        text(get('.day-people h3 small'),String(items.length));
        for (const p of items) {
            let row = rows.get(p.id);
            if (!row) {
                row = document.createElement('li');
                row.dataset.person = p.id;
                row.innerHTML = '<div><b></b><span></span><small></small></div><button></button><button data-action="visit">去找她</button>';
                rows.set(p.id,row);
                people.append(row);
            }
            const [info,action,visit] = row.children;
            const [name,place,activity] = info.children;
            text(name,p.name);
            text(place,p.traveling ? '前往'+p.place : p.place);
            text(activity,p.activity);
            row.classList.toggle('day-here',p.here);
            const [type,label] = p.companion ? ['dismiss','结束同行'] : p.here ? ['follow','一起走'] :
                p.invited ? ['cancel','取消邀约'] : ['invite','约到这里'];
            action.dataset.action = type;
            text(action,label);
            action.setAttribute('aria-label',p.name+' · '+label);
            const arrived = p.here && p.invited && !p.companion;
            visit.dataset.action = arrived ? 'cancel' : 'visit';
            text(visit,arrived ? '取消邀约' : '去找她');
            visit.setAttribute('aria-label',arrived ? p.name+' · 取消邀约' : '去找'+p.name);
            visit.disabled = !arrived && !p.visitable;
        }
    }

    function showDetails({source,locationName,intents,log,people,canImport}) {
        const sandbox = source === 'sandbox';
        text(get('.day-source'),sandbox ? '沙盒副本' : '演示日程');
        text(get('.day-location'),locationName);
        const demo = get('[data-action="demo"]');
        demo.disabled = !sandbox;
        text(demo,sandbox ? '返回演示档' : '演示日程');
        const load = get('[data-action="import"]');
        load.disabled = !canImport;
        load.title = canImport ? '读取当前自由沙盒存档的副本' : '没有可用的自由沙盒存档';
        text(load,sandbox ? '重新导入副本' : '导入沙盒副本');
        fill(get('.day-intents'),intents,(row,item)=>{
            if (!row.children.length) row.innerHTML = '<div><time></time><span></span></div><b></b><small></small>';
            const [meta,label,details] = row.children;
            text(meta.firstChild,clock(item.start)+' – '+clock(item.end));
            text(meta.lastChild,Object.hasOwn(status,item.status) ? status[item.status] : item.status);
            text(label,item.label);
            text(details,[item.names.join('、'),item.place].filter(Boolean).join(' · '));
            row.classList.toggle('day-current',item.status==='active' || item.status==='进行中');
        });
        fill(get('.day-log'),[...log].reverse(),(row,item)=>{
            if (!row.children.length) row.innerHTML = '<time></time><span></span>';
            text(row.firstChild,clock(item.minute));
            text(row.lastChild,item.text);
        });
        showPeople(people);
    }

    function update(snapshot) {
        current = snapshot;
        for (const n of num) text(n,'第 '+snapshot.day+' 天');
        for (const t of time) text(t,clock(snapshot.minute));
        const label = snapshot.paused ? '继续' : '暂停';
        for (const b of pause) {
            b.title = label+'时间';
            b.setAttribute('aria-label',b.title);
            b.setAttribute('aria-pressed',snapshot.paused);
        }
        text(pause[1],label);
        if (dialog.open) showDetails(snapshot);
    }
    function close() {
        if (dialog.open) dialog.close();
    }
    function toggle() {
        if (dialog.open) return close();
        if (!current) return;
        showDetails(current);
        dialog.showModal();
    }
    container.addEventListener('click',async event=>{
        const button = event.target.closest('button');
        if (!button || button.disabled) return;
        const {action,step} = button.dataset;
        if (action === 'open') return toggle();
        if (action === 'close') return close();
        if (action === 'agenda' || action === 'people') {
            columns.dataset.page = action;
            for (const tab of get('.day-tabs').children) tab.setAttribute('aria-pressed',tab===button);
            return;
        }
        if (['visit','import','demo','tomorrow'].includes(action)) close();
        const message = await onAction(action,step ? Number(step) : button.closest('[data-person]')?.dataset.person);
        if (dialog.open && typeof message === 'string') feedback(message);
    },{signal});
    dialog.addEventListener('keydown',e=>{
        e.stopPropagation();
        if (e.code==='KeyT' && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey) close();
    },{signal});
    dialog.addEventListener('close',()=>feedback(),{signal});
    signal?.addEventListener('abort',close,{once:true});
    return {update,isOpen:()=>dialog.open,toggle,close};
}

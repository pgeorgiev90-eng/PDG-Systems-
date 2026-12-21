(function (root) {
'use strict';
const poleCount = item => item.type === 'BLANK' ? 0 :
    Math.max(1, Math.min(12, Math.trunc(Number(item.poles) || (item.type === 'RCBO' ? 2 : item.width))));
const phases = Object.freeze({
    L1:{label:'L1 · жълт',color:'#e0a500'},
    L2:{label:'L2 · зелен',color:'#248440'},
    L3:{label:'L3 · червен',color:'#d63036'},
    COM:{label:'Комутация · черен',color:'#151515'},
    N:{label:'N · син',color:'#087dc2'},
    PE:{label:'PE · жълто-зелен',color:'#f2c321',stripe:'#237b3d'}
});
const key = terminal => terminal.device + ':' + terminal.side + ':' + terminal.pole;
const validEnd = (end, devices) => {
    const device = devices.get(end?.device);
    return !!device && ['top','bottom'].includes(end.side) &&
        Number.isInteger(end.pole) && end.pole >= 0 && end.pole < poleCount(device);
};
function validate(items, connections = []) {
    const devices = new Map();
    for (const item of items) {
        if (item.connectionId === undefined) continue;
        if (typeof item.connectionId !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(item.connectionId) ||
            devices.has(item.connectionId)) throw Error('Невалиден идентификатор на апарат.');
        devices.set(item.connectionId,item);
    }
    if (!Array.isArray(connections) || connections.length > 300) throw Error('Невалиден списък с връзки.');
    const pairs = new Set();
    for (const connection of connections) {
        if (!validEnd(connection?.from,devices) || !validEnd(connection?.to,devices) ||
            connection.from.device === connection.to.device ||
            (connection.phase !== undefined && !Object.hasOwn(phases, connection.phase)) ||
            !Array.isArray(connection.bends) || connection.bends.length > 24 ||
            !connection.bends.every(p => p && Number.isFinite(p.x) && p.x>=0 && p.x<=1600 &&
                Number.isFinite(p.y) && p.y>=0 && p.y<=2400)) throw Error('Невалидна връзка между клеми.');
        const pair = [key(connection.from),key(connection.to)].sort().join('|');
        if (pairs.has(pair)) throw Error('Тези клеми вече са свързани.');
        pairs.add(pair);
    }
    return connections;
}
function terminalPosition(item, terminal, position, width, height) {
    return {
        x:position.x + width * (terminal.pole + .5) / poleCount(item),
        y:position.y + (terminal.side === 'bottom' ? height : 0)
    };
}
function route(start, end, bends = []) {
    const points = [start];
    const append = p => {
        const last = points.at(-1);
        if (last.x !== p.x || last.y !== p.y) points.push(p);
    };
    if (bends.length === 0) {
        const y = (start.y + end.y) / 2;
        bends = [{x:start.x,y}, {x:end.x,y}];
    }
    for (const point of [...bends,end]) {
        const last = points.at(-1);
        if (last.x !== point.x && last.y !== point.y) append({x:last.x,y:point.y});
        append(point);
    }
    return points;
}
function validGroup(positions, fixed, width, height) {
    const overlaps = (a,b) => a.x<b.x+b.width && b.x<a.x+a.width &&
        a.y<b.y+b.height && b.y<a.y+a.height;
    return positions.every((p,i)=>p.x>=0 && p.y>=0 && p.x+p.width<=width && p.y+p.height<=height &&
        !fixed.some(q=>overlaps(p,q)) && !positions.slice(0,i).some(q=>overlaps(p,q)));
}
function audit(items, connections) {
    try {
        validate(items, connections);
    } catch (error) {
        return {errors:[error.message], pending:[]};
    }
    const pending = [];
    if (!connections.length) pending.push('Няма въведени връзки за проверка.');
    const devices = items.filter(item => item.type !== 'BLANK');
    const connected = new Set(connections.flatMap(link => [link.from.device, link.to.device]));
    for (const [index,item] of devices.entries()) {
        const name = item.sku || item.name || 'Апарат ' + (index + 1);
        if (!connected.has(item.connectionId)) pending.push(name + ': няма записани връзки.');
        if (item.sku && ![item.widthMm,item.heightMm,item.depthMm].every(value=>Number.isFinite(value)&&value>0))
            pending.push(name + ': липсват каталожни габарити.');
    }
    return {errors:[],pending};
}
function placeOnPlate(devices, width, height, depth, gap) {
    const placed = [];
    let x = 0, y = 0, rowHeight = 0;
    for (const device of devices) {
        const {widthMm:w,heightMm:h,depthMm:d} = device;
        if (![w,h,d].every(value=>Number.isFinite(value)&&value>0))
            return {error:'Липсват каталожни габарити: '+(device.sku||device.name||'апарат')};
        if (w>width||h>height||d>depth)
            return {error:'Апаратът не се побира: '+(device.sku||device.name||'апарат')};
        if (x+w>width) {
            x=0;
            y+=rowHeight+gap;
            rowHeight=0;
        }
        if (y+h>height)return {error:'Недостатъчно място на монтажната плоча.'};
        placed.push({...device,x,y});
        x+=w+gap;
        rowHeight=Math.max(rowHeight,h);
    }
    return {placed};
}
function proposeBends(from,to,obstacles,bounds){
    const {x:width,y:height}=bounds;
    const inside=p=>p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height;
    const intersects=(a,b,r)=>a.x===b.x
        ?a.x>r.x&&a.x<r.x+r.width&&Math.min(a.y,b.y)<r.y+r.height&&Math.max(a.y,b.y)>r.y
        :a.y>r.y&&a.y<r.y+r.height&&Math.min(a.x,b.x)<r.x+r.width&&Math.max(a.x,b.x)>r.x;
    const lead=p=>({x:p.x,y:p.y+(p.end.side==='top'?-5:5)});
    const start=lead(from),end=lead(to);
    if(!inside(start)||!inside(end))return null;
    const xs=[start.x,end.x,0,width],ys=[start.y,end.y,0,height];
    for(const o of obstacles){
        xs.push(o.x-5,o.x+o.width+5);
        ys.push(o.y-5,o.y+o.height+5);
    }
    const candidates=[...new Set(xs)].map(x=>[start,{x,y:start.y},{x,y:end.y},end])
        .concat([...new Set(ys)].map(y=>[start,{x:start.x,y},{x:end.x,y},end]));
    let best=null,shortest=Infinity;
    for(const bends of candidates){
        if(!bends.every(inside))continue;
        const path=route(from,to,bends);
        if(path.slice(1).some((p,i)=>obstacles.some(o=>intersects(path[i],p,o))))continue;
        const length=path.slice(1).reduce((sum,p,i)=>sum+Math.abs(p.x-path[i].x)+Math.abs(p.y-path[i].y),0);
        if(length<shortest){best=bends;shortest=length;}
    }
    return best;
}
const api = {proposeBends,placeOnPlate,audit,poleCount,key,validate,terminalPosition,route,phases,validGroup};
if (typeof module !== 'undefined') module.exports = api;
root.PDGConnections = api;
})(globalThis);

// Order only unambiguous output-to-input links. Keep disconnected devices visible.
function pdgCircuitLayout(items, links) {
    const indices = new Map(items.map((item, index) => [item.connectionId, index]));
    const children = items.map(() => new Set());
    const incoming = items.map(() => 0);
    for (const link of links) {
        const [out, input] = link.from.side === 'bottom' ? [link.from, link.to] : [link.to, link.from];
        const a = indices.get(out.device), b = indices.get(input.device);
        if (out.side !== 'bottom' || input.side !== 'top' || a == null || b == null || children[a].has(b)) continue;
        children[a].add(b);
        incoming[b]++;
    }
    const queue = [], levels = items.map(() => 0);
    incoming.forEach((count, i) => { if (!count) queue.push(i); });
    for (const i of queue) {
        for (const j of children[i]) {
            levels[j] = Math.max(levels[j], levels[i] + 1);
            if (--incoming[j] === 0) queue.push(j);
        }
    }
    const rows = [], slots = [];
    function insert(i, level) {
        const row = rows[level] ||= [];
        slots[i] = {level, column: row.length};
        row.push(i);
    }
    for (const i of queue) insert(i, levels[i]);
    const unresolved = rows.length;
    incoming.forEach((count, i) => { if (count) insert(i, unresolved); });
    const columns = Math.max(2, ...rows.map(row => row.length));
    for (const entry of slots) entry.column += (columns - rows[entry.level].length) / 2;
    return {slots, columns, depth: rows.length, unresolved: items.length - queue.length};
}

// The editor and the public passport render the same technical sheet.
function pdgTechnicalSheet(project, title, selectDevice, focus=-1) {
    const {items,connections=[]}=project;
    const layout=pdgCircuitLayout(items,connections);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    function shape(tag,attributes,parent=svg){
        const el=document.createElementNS(svg.namespaceURI,tag);
        for(const [name,value] of Object.entries(attributes))el.setAttribute(name,value);
        parent.append(el);
        return el;
    }
    function text(x,y,value,size=14,parent=svg){
        const el=shape('text',{x,y,fill:'#142b46','font-size':size,'font-family':'Arial, sans-serif'},parent);
        el.textContent=value;
        return el;
    }
    function line(d,width=1.6,parent=svg){
        shape('path',{d,fill:'none',stroke:'#182e48','stroke-width':width},parent);
    }
    const parents=items.map(()=>new Set()), children=items.map(()=>new Set());
    const index=new Map(items.map((item,i)=>[item.connectionId,i]));
    for(const link of connections){
        const [out,input]=link.from.side==='bottom'?[link.from,link.to]:[link.to,link.from];
        const a=index.get(out.device), b=index.get(input.device);
        if(out.side==='bottom'&&input.side==='top'&&a!=null&&b!=null){
            parents[b].add(a);children[a].add(b);
        }
    }
    const forest=!layout.unresolved&&parents.every(set=>set.size<=1);
    const leaves=[], centers=[];
    function place(i){
        const start=leaves.length;
        if(!children[i].size)leaves.push(i);
        else for(const child of children[i])place(child);
        centers[i]=(start+leaves.length)/2;
    }
    if(forest)parents.forEach((set,i)=>{if(!set.size)place(i)});
    else items.forEach((_,i)=>leaves.push(i));
    const width=Math.max(1000,leaves.length*134+150);
    const step=(width-140)/Math.max(1,leaves.length);
    const top=Math.max(340,layout.depth*145+84);
    const height=top+256;
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.setAttribute('width',width);
    svg.setAttribute('height',height);
    shape('rect',{x:10,y:10,width:width-20,height:height-20,stroke:'#314863',fill:'white'});
    text(32,42,String(title).slice(0,68),19);
    text(width-185,42,'ЕЛЕКТРО   /   Е-01',15);
    line('M10 58H'+(width-10));
    const coords=layout.slots.map(({level,column},i)=>({
        x:forest?130+centers[i]*step:(column+.5)*width/layout.columns,
        y:133+145*level+(layout.depth===1?52:0)
    }));
    const chain=new Set(),pending=[focus];
    for(const i of pending)if(parents[i]&&!chain.has(i)){chain.add(i);pending.push(...parents[i])}
    if(!connections.length)text(32,86,items.length?'Апарати без връзки':'Изберете апарат от каталога, за да започнете.',15);
    const col=leaves.indexOf(focus);
    if(col>=0)shape('rect',{x:130+step*col,y:coords[focus].y-52,width:step,height:top+217-coords[focus].y,fill:'#e8f1ff'});
    const ids=new Map(items.map((item,i)=>[item.connectionId,i]));
    const drawn=new Set(),feeds=items.map(()=>new Set());
    for(const link of connections){
        const [from,to]=link.from.side==='bottom'?[link.from,link.to]:[link.to,link.from];
        const i=ids.get(from.device),j=ids.get(to.device);
        if(i==null||j==null)continue;
        if(from.side==='bottom'&&to.side==='top')feeds[j].add('Q'+(i+1));
        const key=[i,from.side,j,to.side].join(':');
        if(drawn.has(key))continue;
        drawn.add(key);
        const a=coords[i],b=coords[j];
        const y1=a.y+(from.side==='top'?-32:32);
        const y2=b.y+(to.side==='top'?-32:32);
        const mid=a.y===b.y?a.y-50:y1+(from.side==='top'?-31:31);
        const highlighted=chain.has(i)&&chain.has(j);
        shape('path',{d:'M'+a.x+' '+y1+'V'+mid+'H'+b.x+'V'+y2,stroke:highlighted?'#004bfa':'#182e48','stroke-width':highlighted?2.4:1.6,fill:'none'});
        if(a.x!==b.x)shape('circle',{cx:a.x,cy:mid,r:3,fill:'#182e48'});
    }
    const labels=['Кръг','Наименование','Номинал','Захранване','Монтаж'];
    labels.forEach((label,r)=>{
        line('M10 '+(top+r*33)+'H'+(width-10),1);
        text(21,top+r*33+22,label,13);
    });
    leaves.forEach((i,k)=>{
        const x=130+k*step;
        line('M'+x+' '+top+'v165',1);
        const item=items[i], group=shape('g',{'data-circuit':i});
        if(selectDevice){group.style.cursor='pointer';group.onclick=()=>selectDevice(i)}
        shape('rect',{x,y:top,width:step,height:165,fill:'transparent'},group);
        const mount=item.row==null?'—':project.mode==='free'?'Плоча':'DIN '+(item.row+1)+' / '+(item.col+1);
        ['Q'+(i+1),item.name||item.type,item.rating||'—',[...feeds[i]].join(', ')||'—',mount].forEach((value,r)=>{
            const max=Math.floor(step/8);
            const t=text(x+step/2,top+r*33+22,value.length>max?value.slice(0,max-1)+'…':value,13,group);
            t.setAttribute('text-anchor','middle');
            if(i===focus)t.setAttribute('fill','#004bfa');
        });
        if(forest)line('M'+coords[i].x+' '+(coords[i].y+32)+'v24m-6 -7l6 7 6 -7');
    });
    line('M10 '+(top+165)+'H'+(width-10));
    text(32,top+202,'PDG Systems',21).setAttribute('font-weight','bold');
    text(235,top+202,'Еднолинейна схема и списък на кръговете',17);
    text(width-95,top+214,'Е-01',21);
    items.forEach((item,i)=>{
        const {x,y}=coords[i],type=item.catalogType||item.type;
        const group=shape('g',{'data-sheet-device':i});
        shape('title',{},group).textContent=[item.name,item.sku,item.rating].filter(Boolean).join(' · ');
        if(selectDevice){
            group.style.cursor='pointer';
            group.addEventListener('click',()=>selectDevice(i));
        }
        shape('rect',{x:x-33,y:y-32,width:112,height:64,fill:'transparent'},group);
        const symbol=window.PDGSchematicSymbols?.paths[type];
        if(typeof symbol==='string'){
            line('M'+x+' '+(y-32)+'v15m0 34v15',1.8,group);
            shape('path',{d:symbol,transform:'translate('+x+' '+y+')',stroke:'#132a44','stroke-width':2,fill:'none'},group);
        }else{
            line('M'+x+' '+(y-32)+'v16m0 32v16',1.8,group);
            shape('rect',{x:x-14,y:y-16,width:28,height:32,stroke:'#182e48',fill:'white'},group);
        }
        text(x+20,y-3,'Q'+(i+1),15,group);
        text(x+20,y+15,String(item.rating||type).slice(0,14),12,group);
        if(chain.has(i))for(const el of group.children){
            if(el.tagName==='path')el.setAttribute('stroke','#004bfa');
            if(el.tagName==='text')el.setAttribute('fill','#004bfa');
        }
    });
    text(32,height-34,'Записани връзки: '+connections.length+'   /   Апарати: '+items.length+
        (layout.unresolved?'   /   Проверете цикличните връзки.':''),14);
    return svg;
}

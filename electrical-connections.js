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

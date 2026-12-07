const clean = value => typeof value === 'string' ? value.trim().slice(0,120) : '';
const normal = value => clean(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const codeKeys = ['SKU','ARTICLE','ARTICLENO','ARTIKELNUMMER','PARTNO','PARTNUMBER','CATALOGNO','CATALOGNUMBER','EAN','MODEL'];
const infoKeys = ['NAME','DESCRIPTION','MANUFACTURER','RATING','CURRENT','POLES','WIDTH','HEIGHT','DEPTH','TAG'];
export function equipmentFromDwg(database) {
    const rows = new Map();
    let blocks = 0;
    for (const entity of database.entities || []) {
        if (entity.type !== 'INSERT') continue;
        blocks++;
        const block = clean(entity.name);
        const attributes = new Map();
        for (const attr of entity.attribs || []) {
            const key = normal(attr.tag || attr.attrTag);
            const value = clean(attr.text?.text);
            if (key && value) attributes.set(key,value);
        }
        const codes = [...new Set(codeKeys.map(key=>attributes.get(key)).filter(Boolean))];
        // Many manufacturer blocks use their SKU as the block name.
        const blockTokens = block.split(/[^a-z0-9-]+/i).filter(token=>/[a-z]/i.test(token)&&/\d/.test(token)&&token.length>=5);
        const candidates = [...new Set([...codes,block,...blockTokens])].filter(Boolean);
        const details = Object.fromEntries(infoKeys.filter(key=>attributes.has(key)).map(key=>[key,attributes.get(key)]));
        const key = JSON.stringify([block,codes,details]);
        if (rows.has(key)) rows.get(key).count++;
        else if (rows.size<250) rows.set(key,{block,codes,candidates,details,count:1});
    }
    return {blocks, rows:[...rows.values()], shown:[...rows.values()].reduce((sum,row)=>sum+row.count,0)};
}

export function equipmentFromAsciiDxf(text) {
    const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
    let section='',entity=null,parent=null,sawEntities=false;
    const inserts=[];
    const values=code=>entity.groups.find(group=>group[0]===code)?.[1];
    function flush(){
        if(!entity)return;
        if(entity.type==='SECTION'){
            section=values(2)||'';
            if(section==='ENTITIES')sawEntities=true;
        }else if(entity.type==='ENDSEC'){
            section='';
            parent=null;
        }else if(section==='ENTITIES'&&entity.type==='INSERT'){
            const paper=values(67)==='1'||/^(?!model$).+/i.test(values(410)||'');
            parent=paper?null:{type:'INSERT',name:values(2),attribs:[]};
            if(parent)inserts.push(parent);
        }else if(section==='ENTITIES'&&entity.type==='ATTRIB'&&parent){
            parent.attribs.push({tag:values(2),text:{text:values(1)}});
        }else{
            parent=null;
        }
    }
    for(let i=0;i+1<lines.length;i+=2){
        const code=lines[i].trim(),value=lines[i+1].trim();
        if(!/^\d+$/.test(code))throw Error('Файлът не е поддържан текстов DXF.');
        const group=Number(code);
        if(group===0){
            flush();
            entity={type:value.toUpperCase(),groups:[]};
        }else if(entity&&[1,2,67,410].includes(group)){
            entity.groups.push([group,value]);
        }
    }
    flush();
    if(!sawEntities)throw Error('В DXF липсва секция ENTITIES.');
    return equipmentFromDwg({entities:inserts});
}

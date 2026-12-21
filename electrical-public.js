(() => {
    'use strict';
    const {items,connections}=JSON.parse(document.getElementById('boardData').textContent);
    const svg=pdgTechnicalSheet({items,connections},'Еднолинейна схема');
    const table=document.createElement('table');
    const row=(...values)=>{
        const tr=table.insertRow();
        for(const value of values)tr.insertCell().textContent=value;
    };
    row('Клема','Клема','Проводник');
    function terminal(end){
        return 'Q'+(Number(end.device)+1)+' · '+(end.side==='top'?'Г':'Д')+(end.pole+1);
    }
    for(const {from,to,phase} of connections){
        row(terminal(from),terminal(to),phase||'—');
    }
    document.getElementById('publicDrawing').append(svg);
    const list=document.getElementById('terminals');
    list.append('Г — горна клема, Д — долна клема. Връзки по записаната схема: '+connections.length,table);
    document.getElementById('print').onclick=()=>window.print();
})();

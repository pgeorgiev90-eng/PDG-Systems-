(() => {
  'use strict';
  const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  const money=cents=>(Number(cents)/100).toLocaleString('bg-BG',{style:'currency',currency:'EUR'});
  const choices=[
    ['cash_on_delivery','При доставка','Плащане при получаване, след потвърждение на доставката.'],
    ['bank_transfer','По банков път','Ще получите данни за превод след потвърждение.'],
    ['unicredit','На изплащане с UniCredit','Изберете срок и продължете към кандидатстване.'],
  ];
  window.PDGPaymentChoice=function({form,submit,quote,id,normalLabel}) {
    const fieldset=node('fieldset');fieldset.className='order-payment-choice';if(id)fieldset.id=id;
    fieldset.append(node('legend','Начин на плащане'));
    const options=node('div');options.className='payment-options';fieldset.append(options);
    let config={},version=0,creditInput,creditNote,signature='';
    for(const [value,title,description] of choices){
      const label=node('label');label.className='payment-option';
      const input=node('input');input.type='radio';input.name='payment_method';input.value=value;input.required=true;
      const copy=node('span');const note=node('small',description);copy.append(node('strong',title),note);
      if(value==='unicredit'){
        creditInput=input;creditNote=note;input.disabled=true;note.textContent='Проверяваме достъпността на кандидатстването…';
        const logo=node('img');logo.src='/assets/unicredit-financing.svg';logo.alt='UniCredit';logo.width=105;logo.height=22;copy.append(logo);
      }
      label.append(input,copy);options.append(label);
    }
    const panel=node('div');panel.className='payment-credit-panel';panel.hidden=true;
    const result=node('p');result.setAttribute('role','status');
    const termLabel=node('label','Срок и ориентировъчна месечна вноска');
    const terms=node('select');terms.add(new Option('Изберете срок',''));terms.disabled=true;termLabel.append(terms);
    const retry=node('button','Изчисли отново');retry.type='button';retry.hidden=true;
    panel.append(result,termLabel,retry);fieldset.append(panel);form.prepend(fieldset);
    function method(){return fieldset.querySelector('input:checked')?.value||'';}
    async function loadTerms(){
      const current=++version;
      terms.length=1;terms.value='';terms.disabled=true;termLabel.hidden=true;retry.hidden=true;
      result.textContent='Изчисляване на условията…';
      try{
        const data=await quote();
        if(current!==version||method()!=='unicredit')return;
        if(!data.terms?.length)throw Error('no_terms');
        for(const t of data.terms)terms.add(new Option(t.months+' мес. × '+money(t.monthlyCents),String(t.months)));
        termLabel.hidden=false;terms.disabled=false;
        result.textContent='Ориентировъчни вноски върху '+money(data.totalCents)+' с ДДС, при 0 € първоначална вноска.'+
          (config.financingSandbox?' Тестова среда – не е реално финансиране.':'');
      }catch(error){
        if(current!==version)return;
        result.textContent='Условията временно не са достъпни. Опитайте отново или изберете друг начин на плащане.';
        retry.hidden=false;
      }
    }
    function reset(clear=false){
      ++version;terms.length=1;terms.value='';terms.disabled=true;
      if(clear)for(const radio of fieldset.querySelectorAll('input[type=radio]'))radio.checked=false;
      const credit=method()==='unicredit';
      panel.hidden=!credit;terms.required=credit;termLabel.hidden=true;retry.hidden=true;result.textContent='';
      submit.textContent=credit?(config.financingSandbox?'Продължи към тестова среда на UniCredit':'Продължи към UniCredit'):normalLabel;
      if(credit)void loadTerms();
    }
    options.addEventListener('change',()=>reset());
    retry.onclick=loadTerms;
    return {
      fieldset,reset,
      setConfig(next,newSignature='',preferCredit=false){
        config=next||{};
        creditInput.disabled=!config.financingApplications;
        creditNote.textContent=creditInput.disabled?'Онлайн кандидатстването временно не е достъпно.':'Изберете срок и продължете към кандидатстване.';
        if(creditInput.disabled&&creditInput.checked)creditInput.checked=false;
        if(preferCredit&&!creditInput.disabled&&!method())creditInput.checked=true;
        if(newSignature!==signature||preferCredit||creditInput.disabled){signature=newSignature;reset();}
      },
      payload(){
        const selected=method();
        if(!selected)throw Error('invalid_payment_method');
        if(selected==='unicredit'&&(!terms.value||terms.disabled))throw Error('choose_financing_term');
        return {payment_method:selected,...(selected==='unicredit'?{financingMonths:Number(terms.value)}:{})};
      },
      lock(busy){fieldset.disabled=busy;}
    };
  };
  window.PDGPostToBank=function(redirect){
    const form=node('form');form.method='POST';form.action=redirect.action;
    for(const [name,value] of redirect.fields){const field=node('input');field.type='hidden';field.name=name;field.value=value;form.append(field);}
    document.body.append(form);form.submit();
  };
})();

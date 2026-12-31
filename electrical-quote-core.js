(function(root){
'use strict';
function calculate(lines,vat=20,labour=0){
 const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
 if(!valid(vat)||vat>100||!valid(labour))throw Error('Невалидно ДДС или монтаж');
 const max=BigInt(Number.MAX_SAFE_INTEGER);
 const checked=n=>{if(n<0n||n>max)throw Error('Сумата е извън допустимия диапазон');return n;};
 // Interpret the decimal representation of each finite input, avoiding binary
 // floating-point multiplication and epsilon-dependent half-cent rounding.
 const decimal=n=>{
  const [mantissa,exponent='0']=String(n).split('e');
  const [whole,fraction='']=mantissa.split('.');
  const scale=fraction.length-Number(exponent);
  const digits=BigInt(whole+fraction);
  return scale<=0?[digits*10n**BigInt(-scale),1n]:[digits,10n**BigInt(scale)];
 };
 const halfUp=(n,d)=>checked((2n*n+d)/(2n*d));
 const cents=n=>{const [a,b]=decimal(n);return halfUp(a*100n,b);};
 // Retain cents throughout aggregation and tax calculation.
 let subtotal=0n,missing=0;
 const rows=lines.filter(l=>l.included!==false).map(l=>{
  if(!valid(l.quantity))throw Error('Невалидно количество');
  const known=valid(l.unitPrice);let amount=null;
  if(!known)missing++;
  else{
   const [q,qd]=decimal(l.quantity),[p,pd]=decimal(l.unitPrice);
   const value=halfUp(q*p*100n,qd*pd);
   subtotal=checked(subtotal+value);amount=Number(value)/100;
  }
  return {...l,amount};
 });
 subtotal=checked(subtotal+cents(labour));
 const [v,vd]=decimal(vat),tax=halfUp(subtotal*v,vd*100n);
 return {rows,subtotal:Number(subtotal)/100,tax:Number(tax)/100,total:Number(checked(subtotal+tax))/100,missing,complete:missing===0};
}
const api={calculate};if(typeof module!=='undefined')module.exports=api;root.PDGQuoteCore=api;
})(typeof globalThis!=='undefined'?globalThis:this);

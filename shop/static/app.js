(function(){
var $=function(s,r){return(r||document).querySelector(s)},$$=function(s,r){return[].slice.call((r||document).querySelectorAll(s))};
var SH=window.SHOP||{},R=SH.root||"/",IDX=SH.demo?"index.html":"";
function IMG(u){return SH.root?R+u.slice(1):u}
function U(u){return SH.root?R+u.slice(1)+IDX:u}
var CUR=(window.SHOP||{}).cur||"₸";
function money(v){return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g," ")+" "+CUR}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
/* корзина */
function getCart(){try{return JSON.parse(localStorage.getItem("cart")||"{}")}catch(e){return{}}}
function setCart(c){try{localStorage.setItem("cart",JSON.stringify(c))}catch(e){}badge()}
function badge(){var n=0,c=getCart();for(var k in c)n+=c[k];$("#cc").textContent=n;$$(".cc2").forEach(function(x){x.textContent=n})}
badge();
document.addEventListener("click",function(ev){
 var st=ev.target.closest("[data-addset]");if(st){var cc=getCart();st.dataset.addset.split(",").forEach(function(i){cc[i]=(cc[i]||0)+1});setCart(cc);var tt=st.textContent;st.textContent="✓ Добавлено";setTimeout(function(){st.textContent=tt},1400);return}
 var b=ev.target.closest("[data-add]");if(!b)return;
 var q=b.dataset.qty?Math.max(1,parseInt($(b.dataset.qty).value)||1):1,c=getCart();
 c[b.dataset.add]=(c[b.dataset.add]||0)+q;setCart(c);
 var t=b.textContent;b.textContent="✓ Добавлено";b.classList.add("done");
 setTimeout(function(){b.textContent=t;b.classList.remove("done")},1200);
});
/* данные каталога (лениво) */
var DB=null;function db(){return DB||(DB=fetch(R+"products.json").then(function(r){return r.json()}))}
/* поиск */
function find(q,lim){q=q.toLowerCase().split(/\s+/).filter(Boolean);
 return db().then(function(a){var r=a.filter(function(p){if(!p.r)return false;var s=(p.n+" "+p.b+" "+p.c).toLowerCase();return q.every(function(w){return s.indexOf(w)>-1})});return lim?r.slice(0,lim):r})}
var qi=$("#q"),sr=$("#sres"),tm;
if(qi){qi.addEventListener("input",function(){clearTimeout(tm);var v=qi.value.trim();
 if(v.length<2){sr.style.display="none";return}
 tm=setTimeout(function(){find(v,8).then(function(r){
  sr.innerHTML=r.length?r.map(function(p){return'<a href="'+U(p.u)+'"><span>'+esc(p.n)+'</span><b>'+money(p.p)+'</b></a>'}).join("")+'<a href="'+R+'search/'+IDX+'?q='+encodeURIComponent(v)+'">Все результаты →</a>':'<a>Ничего не найдено</a>';
  sr.style.display="block"})},200)});
 qi.addEventListener("keydown",function(e){if(e.key==="Enter"&&qi.value.trim())location.href=R+"search/"+IDX+"?q="+encodeURIComponent(qi.value.trim())});
 document.addEventListener("click",function(e){if(!e.target.closest(".search"))sr.style.display="none"})}
function tile(p){return'<article class="card"><a class="im" href="'+U(p.u)+'">'+(p.im?'<img loading="lazy" src="'+esc(IMG(p.im))+'" alt="">':'<span class="ph">'+p.g+'</span>')+'</a><a class="nm" href="'+U(p.u)+'">'+esc(p.n)+'</a><div class="br">'+esc(p.b)+'</div><div class="pr"><b'+(p.p?'':' class="ask"')+'>'+(p.p?money(p.p):"Цена по запросу")+'</b></div>'+(p.p?'<button class="add" data-add="'+p.i+'">В корзину</button>':'<a class="add" href="'+U(p.u)+'">Подробнее</a>')+'</article>'}
if($("#sgrid")){var sq=new URLSearchParams(location.search).get("q")||"";if(qi)qi.value=sq;
 find(sq).then(function(r){$("#scnt").textContent=r.length?"Найдено: "+r.length:"Ничего не найдено";$("#sgrid").innerHTML=r.slice(0,120).map(tile).join("")})}
/* фильтры каталога */
var list=$("#list");
if(list){var cards=$$(".card",list),PAGE=24,shown=PAGE,more=$("#more");
 var base=cards.slice();
 function apply(){
  var FK=["b","col","sz","mt"],F={};FK.forEach(function(k){F[k]=$$('input[name='+k+']:checked').map(function(x){return x.value})});var mn=parseFloat($("#pmin").value)||0,mx=parseFloat($("#pmax").value)||1e12,st=$("#instock").checked,so=$("#sort").value;
  var P=function(c){return+c.dataset.p||1e12};var v=base.filter(function(c){var p=+c.dataset.p;return FK.every(function(k){if(!F[k].length)return true;var cv=(c.dataset[k]||"").split("|");return F[k].some(function(v){return cv.indexOf(v)>-1})})&&p>=mn&&p<=mx&&(!st||+c.dataset.s>0)});
  if(so)v.sort(function(x,y){return so==="pa"?P(x)-P(y):so==="pd"?(+y.dataset.p||0)-(+x.dataset.p||0):x.dataset.n.localeCompare(y.dataset.n,"ru")});
  cards.forEach(function(c){c.style.display="none"});
  v.forEach(function(c,i){list.appendChild(c);c.style.display=i<shown?"":"none"});
  $("#cnt").textContent=v.length+" товаров";more.hidden=v.length<=shown;apply.n=v.length}
 function reset(){shown=PAGE;apply()}
 $$(".filters input,#sort").forEach(function(x){x.addEventListener(x.type==="number"?"input":"change",reset)});
 $("#reset").addEventListener("click",function(){$$(".filters input").forEach(function(x){x.type==="checkbox"?x.checked=false:x.value=""});$("#sort").value="";reset()});
 more.addEventListener("click",function(){shown+=PAGE;apply()});apply()}
/* корзина: страница */
var cartEl=$("#cart");
if(cartEl){db().then(function(all){var map={};all.forEach(function(p){map[p.i]=p});
 function draw(){var c=getCart(),ids=Object.keys(c).filter(function(i){return map[i]}),t=0;
  if(!ids.length){cartEl.innerHTML='<p>Корзина пуста. <a href="'+R+IDX+'" style="color:var(--acc)">Перейти в каталог</a></p>';$("#lead").hidden=true;return}
  cartEl.innerHTML=ids.map(function(i){var p=map[i],q=c[i];t+=p.p*q;return'<div class="crow"><a href="'+U(p.u)+'">'+esc(p.n)+'</a><input type="number" min="1" value="'+q+'" data-q="'+i+'"><b>'+money(p.p*q)+'</b><button data-rm="'+i+'" title="Удалить">×</button></div>'}).join("")+'<div class="total">Итого: <b>'+money(t)+'</b></div>';
  $("#lead").hidden=false}
 cartEl.addEventListener("change",function(e){var i=e.target.dataset.q;if(!i)return;var c=getCart();c[i]=Math.max(1,parseInt(e.target.value)||1);setCart(c);draw()});
 cartEl.addEventListener("click",function(e){var i=e.target.dataset.rm;if(!i)return;var c=getCart();delete c[i];setCart(c);draw()});
 draw();
 $("#lead").addEventListener("submit",function(e){e.preventDefault();var f=e.target,m=$("#msg"),c=getCart();
  var items=Object.keys(c).filter(function(i){return map[i]}).map(function(i){return{id:i,name:map[i].n,qty:c[i],price:map[i].p}});
  if(SH.demo){m.textContent="Демо: в рабочей версии заявка уходит менеджеру в Telegram.";return}
  m.textContent="Отправляем…";
  fetch(window.SHOP.leadUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:f.name.value,phone:f.phone.value,comment:f.comment.value,site:f.site.value,items:items})})
  .then(function(r){if(!r.ok)throw 0;setCart({});draw();f.reset();m.textContent="Спасибо! Менеджер свяжется с вами в рабочее время."})
  .catch(function(){m.textContent="Не удалось отправить. Позвоните или напишите в WhatsApp."})})})}
})();

document.addEventListener("click",function(ev){
  var a=ev.target.closest&&ev.target.closest("a.sz");if(!a)return;ev.preventDefault();
  var d=a.dataset,$=function(s){return document.querySelector(s)};
  document.querySelectorAll("a.sz").forEach(function(x){x.classList.toggle("on",x===a)});
  $(".pdp h1").textContent=d.name;$(".pdp .sku").textContent="Артикул: "+d.id;
  var f=function(n){return Number(n).toLocaleString("ru-RU").replace(/\u00a0/g," ")+" ₸"};
  var pr=$(".pdp .price");if(pr&&+d.price)pr.innerHTML="<b>"+f(d.price)+"</b>"+(+d.old?"<s>"+f(d.old)+"</s>":"");
  var b=$(".pdp .add.big[data-add]");if(b)b.dataset.add=d.id;document.querySelectorAll(".pacts [data-fav],.pacts [data-cmp]").forEach(function(x){if(x.dataset.fav!==undefined)x.dataset.fav=d.id;else x.dataset.cmp=d.id});var oc=$("#oc");if(oc){oc.dataset.name=d.name;oc.dataset.price=d.price}if(window.__paint)window.__paint();
  var im=$(".pimg img");if(im&&d.img){im.src=(im.getAttribute("src").replace(/images\/[^\/]+$/,"")||"/")+"images/"+d.img.split("/").pop();im.alt=d.name}
  var pd=$("#pdesc");if(pd)pd.textContent=d.desc;
  document.querySelectorAll(".specs tr").forEach(function(r){if(r.firstChild.textContent===a.parentNode.dataset.kind)r.lastChild.textContent=d.label});
  var cr=document.querySelector(".crumbs span");if(cr)cr.textContent=d.name;
  document.title=d.name+document.title.slice(document.title.indexOf(" — "));
  try{history.replaceState(null,"",a.getAttribute("href"))}catch(e){}
});

document.addEventListener("mousemove",function(ev){var b=ev.target.closest&&ev.target.closest(".pimg");if(!b)return;var i=b.querySelector("img");if(!i)return;var r=b.getBoundingClientRect();i.style.transformOrigin=((ev.clientX-r.left)/r.width*100)+"% "+((ev.clientY-r.top)/r.height*100)+"%"});

document.addEventListener("click",function(ev){var i=ev.target.closest&&ev.target.closest(".pimg img");if(!i)return;
  var o=document.createElement("div");o.id="lb";o.innerHTML='<img src="'+i.src+'" alt="">';
  var x=function(){o.remove();document.removeEventListener("keydown",k)},k=function(e){if(e.key==="Escape")x()};
  o.onclick=x;document.addEventListener("keydown",k);document.body.appendChild(o)});

(function(){var s=document.querySelector(".slider");if(!s)return;var sl=s.querySelectorAll(".slide"),d=s.querySelectorAll(".dots i"),n=0,t;
function go(i){n=(i+sl.length)%sl.length;sl.forEach(function(x,k){x.classList.toggle("on",k===n)});d.forEach(function(x,k){x.classList.toggle("on",k===n)})}
function run(){clearInterval(t);t=setInterval(function(){go(n+1)},5000)}
s.querySelector(".prev").onclick=function(){go(n-1);run()};s.querySelector(".next").onclick=function(){go(n+1);run()};
d.forEach(function(x,k){x.onclick=function(){go(k);run()}});s.onmouseenter=function(){clearInterval(t)};s.onmouseleave=run;run()})();

/* избранное, сравнение, быстрый заказ, заказ в WhatsApp, язык */
(function(){
var $=function(s,r){return(r||document).querySelector(s)},$$=function(s,r){return[].slice.call((r||document).querySelectorAll(s))};
var SH=window.SHOP||{},R=SH.root||"/",IDX=SH.demo?"index.html":"",CUR=SH.cur||"₸";
function IMG(u){return SH.root?R+u.slice(1):u}function U(u){return SH.root?R+u.slice(1)+IDX:u}
function money(v){return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g," ")+" "+CUR}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function get(k){try{return JSON.parse(localStorage.getItem(k)||"[]")}catch(e){return[]}}
function put(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}paint()}
var DB=null;function db(){return DB||(DB=fetch(R+"products.json").then(function(r){return r.json()}))}
function paint(){var f=get("fav"),c=get("cmp"),a=$("#fc"),b=$("#pc");if(a)a.textContent=f.length;if(b)b.textContent=c.length;
 $$("[data-fav]").forEach(function(x){var on=f.indexOf(x.dataset.fav)>-1;x.classList.toggle("on",on);x.textContent=x.classList.contains("fv")?(on?"♥":"♡"):(on?"♥ В избранном":"♡ В избранное")});
 $$("[data-cmp]:not(.cmprm)").forEach(function(x){var on=c.indexOf(x.dataset.cmp)>-1;x.classList.toggle("on",on);x.textContent=x.classList.contains("cp")?"⇄":(on?"⇄ В сравнении":"⇄ Сравнить")})}
window.__paint=paint;paint();
document.addEventListener("click",function(ev){
 var t=ev.target.closest&&ev.target.closest("[data-fav],[data-cmp],[data-oc],[data-close],#waorder,#lang");if(!t)return;
 if(t.dataset.fav!==undefined){var f=get("fav"),i=f.indexOf(t.dataset.fav);i>-1?f.splice(i,1):f.push(t.dataset.fav);put("fav",f);if($("#favgrid"))favPage()}
 else if(t.dataset.cmp!==undefined){var c=get("cmp"),j=c.indexOf(t.dataset.cmp);if(j>-1)c.splice(j,1);else{c.push(t.dataset.cmp);if(c.length>4)c.shift()}put("cmp",c);if($("#cmp"))cmpPage()}
 else if(t.dataset.oc!==undefined)oneClick(t);
 else if(t.dataset.close!==undefined){var m=$("#ocm");if(m)m.remove()}
 else if(t.id==="waorder"){ev.preventDefault();waOrder()}
 else if(t.id==="lang"){try{localStorage.setItem("lang",L==="kz"?"ru":"kz")}catch(e){}location.reload()}
});
/* страницы */
function tile(p){return'<article class="card"><a class="im" href="'+U(p.u)+'">'+(p.im?'<img loading="lazy" src="'+esc(IMG(p.im))+'" alt="">':'<span class="ph">'+p.g+'</span>')+'</a><span class="acts"><button class="fv" data-fav="'+p.i+'">♡</button><button class="cp" data-cmp="'+p.i+'">⇄</button></span><a class="nm" href="'+U(p.u)+'">'+esc(p.n)+'</a><div class="br">'+esc(p.b)+'</div><div class="pr"><b'+(p.p?'':' class="ask"')+'>'+(p.p?money(p.p):"Цена по запросу")+'</b></div>'+(p.p?'<button class="add" data-add="'+p.i+'">В корзину</button>':'<a class="add" href="'+U(p.u)+'">Подробнее</a>')+'</article>'}
function favPage(){db().then(function(all){var m={};all.forEach(function(p){m[p.i]=p});var f=get("fav").filter(function(i){return m[i]});
 $("#favgrid").innerHTML=f.length?f.map(function(i){return tile(m[i])}).join(""):'<p>Избранное пусто. Нажмите ♡ на карточке товара.</p>';paint();tr(document.body)})}
function cmpPage(){db().then(function(all){var m={};all.forEach(function(p){m[p.i]=p});var c=get("cmp").filter(function(i){return m[i]}),el=$("#cmp");
 if(!c.length){el.innerHTML='<p>Сравнение пусто. Нажмите «Сравнить» на карточке товара.</p>';tr(el);return}
 var keys=[];c.forEach(function(i){m[i].sp.forEach(function(s){if(keys.indexOf(s[0])<0)keys.push(s[0])})});
 var h='<table class="cmpt"><tr><th></th>'+c.map(function(i){var p=m[i];return'<td><a href="'+U(p.u)+'">'+(p.im?'<img src="'+esc(IMG(p.im))+'" alt="">':'')+'<span>'+esc(p.n)+'</span></a><button class="ghost cmprm" data-cmp="'+i+'">× Убрать</button></td>'}).join("")+'</tr>';
 h+='<tr><th>Цена</th>'+c.map(function(i){return'<td><b>'+(m[i].p?money(m[i].p):"Цена по запросу")+'</b></td>'}).join("")+'</tr>';
 h+='<tr><th>Бренд</th>'+c.map(function(i){return'<td>'+esc(m[i].b||"—")+'</td>'}).join("")+'</tr>';
 keys.forEach(function(k){h+='<tr><th>'+esc(k)+'</th>'+c.map(function(i){var v="—";m[i].sp.forEach(function(s){if(s[0]===k)v=s[1]});return'<td>'+esc(v)+'</td>'}).join("")+'</tr>'});
 el.innerHTML=h+'</table>';paint();tr(el)})}
if($("#favgrid"))favPage();if($("#cmp"))cmpPage();
/* быстрый заказ в 1 клик */
function send(payload,msg,done){
 if(SH.demo||!SH.leadUrl){msg.textContent=T("Демо: в рабочей версии заявка уходит менеджеру в Telegram.");return}
 msg.textContent=T("Отправляем…");
 fetch(SH.leadUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)})
 .then(function(r){if(!r.ok)throw 0;msg.textContent=T("Спасибо! Менеджер свяжется с вами в рабочее время.");done&&done()})
 .catch(function(){msg.textContent=T("Не удалось отправить. Позвоните или напишите в WhatsApp.")})}
function oneClick(b){var o=$("#ocm");if(o)o.remove();var m=document.createElement("div");m.id="ocm";
 m.innerHTML='<form class="ocf"><h3>Быстрый заказ</h3><p class="mut">Оставьте имя и телефон, менеджер перезвонит и уточнит детали.</p><b>'+esc(b.dataset.name)+'</b><input name="name" placeholder="Ваше имя" required><input name="phone" type="tel" placeholder="Телефон" required><input name="site" class="hp" tabindex="-1" autocomplete="off"><button class="btn" type="submit">Отправить</button><button type="button" class="ghost" data-close>Закрыть</button><p class="ocmsg"></p></form>';
 document.body.appendChild(m);tr(m);
 m.addEventListener("click",function(e){if(e.target===m)m.remove()});
 m.querySelector("form").addEventListener("submit",function(e){e.preventDefault();var f=e.target;
  send({name:f.name.value,phone:f.phone.value,site:f.site.value,comment:"Быстрый заказ (1 клик). Страница: "+location.href,items:[{id:"",name:b.dataset.name,qty:1,price:+b.dataset.price||0}]},m.querySelector(".ocmsg"),function(){f.reset()})})}
$$(".rq").forEach(function(f){f.addEventListener("submit",function(e){e.preventDefault();
 send({name:f.name.value,phone:f.phone.value,site:f.site.value,comment:f.dataset.kind+": "+f.comment.value+". Страница: "+location.href,items:[]},f.querySelector(".rqmsg"),function(){f.reset()})})});
/* боковое меню */
(function(){var bt=$("#menubtn");if(!bt)return;function op(v){document.body.classList.toggle("menu-open",v);bt.setAttribute("aria-expanded",v?"true":"false")}
bt.addEventListener("click",function(){op(!document.body.classList.contains("menu-open"))});
$("#navov").addEventListener("click",function(){op(false)});$("#navx").addEventListener("click",function(){op(false)});
document.addEventListener("keydown",function(e){if(e.key==="Escape")op(false)});
$$("#navdr a").forEach(function(a){a.addEventListener("click",function(){op(false)})})})();
/* заказ в WhatsApp из корзины */
var cartEl=$("#cart"),wo=$("#waorder");
function waShow(){if(wo)wo.hidden=!$(".crow",cartEl)}
if(cartEl&&wo){new MutationObserver(waShow).observe(cartEl,{childList:true});waShow()}
function waOrder(){db().then(function(all){var m={};all.forEach(function(p){m[p.i]=p});var c={};try{c=JSON.parse(localStorage.getItem("cart")||"{}")}catch(e){}
 var t=0,l=Object.keys(c).filter(function(i){return m[i]}).map(function(i){var s=m[i].p*c[i];t+=s;return"• "+m[i].n+" × "+c[i]+(m[i].p?" = "+money(s):"")});
 if(!l.length)return;var txt="Здравствуйте! Хочу заказать:\n"+l.join("\n")+"\nИтого: "+money(t),w=SH.wa||"";
 window.open(w+(w.indexOf("?")>-1?"&":"?")+"text="+encodeURIComponent(txt),"_blank")})}
/* недавно просмотренные */
var pd=$(".pdp");if(pd&&pd.dataset.pid){var rv=get("rv"),cur=pd.dataset.pid;
 db().then(function(all){var m={};all.forEach(function(p){m[p.i]=p});var ids=rv.filter(function(i){return i!==cur&&m[i]&&m[i].r}).slice(0,4);
  if(ids.length&&$("#rv")){$("#rv").innerHTML='<h2>Вы смотрели</h2><div class="grid">'+ids.map(function(i){return tile(m[i])}).join("")+'</div>';paint();tr($("#rv"))}});
 var n=[cur].concat(rv.filter(function(i){return i!==cur})).slice(0,12);try{localStorage.setItem("rv",JSON.stringify(n))}catch(e){}}
/* язык RU / KZ */
var L="ru";try{L=localStorage.getItem("lang")==="kz"?"kz":"ru"}catch(e){}
var D=null,RE=[];
function T(s){return D&&D[s]||s}
function tx(s){if(!D)return s;var o=D[s];if(o)return o;
 for(var i=0;i<RE.length;i++){var r=RE[i];if(r[0].test(s))return s.replace(r[0],function(){var a=arguments;return r[1].replace(/\$(\d)/g,function(_,n){var c=a[+n];return D[c]||c})})}return s}
function tr(root){if(!D||!root)return;var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,null),n,list=[];
 while(n=w.nextNode()){var p=n.parentNode;if(p&&/^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName))continue;list.push(n)}
 list.forEach(function(n){var v=n.nodeValue,t=v.trim();if(!t)return;var o=D[v]?D[v]:null;if(o){n.nodeValue=o;return}
  var k=tx(t);if(k!==t)n.nodeValue=v.replace(t,k)});
 $$("[placeholder],[title],[aria-label]",root.nodeType===1?root:document).concat(root.nodeType===1?[root]:[]).forEach(function(el){["placeholder","title","aria-label"].forEach(function(a){var v=el.getAttribute&&el.getAttribute(a);if(v){var k=tx(v);if(k!==v)el.setAttribute(a,k)}})})}
var lb=$("#lang");if(lb)lb.textContent=L==="kz"?"РУС":"ҚАЗ";
if(L==="kz"){document.documentElement.lang="kk";fetch(R+"i18n-kz.json").then(function(r){return r.json()}).then(function(j){
 D=j.d;RE=j.r.map(function(x){return[new RegExp(x[0]),x[1].replace(/\\(\d)/g,"$$$1")]});tr(document.body);
 var busy=false;new MutationObserver(function(ms){if(busy)return;busy=true;setTimeout(function(){busy=false;tr(document.body)},50)}).observe(document.body,{childList:true,subtree:true})}).catch(function(){})}

/* калькуляторы материалов */
function nm(x){return parseFloat(String(x).replace(",","."))}
function dm(n){var m=n.match(/(\d+(?:[.,]\d+)?)\s*[×xх]\s*(\d+(?:[.,]\d+)?)(?:\s*[×xх]\s*(\d+(?:[.,]\d+)?))?\s*(мм|м)?/i);if(!m)return null;
 var a=nm(m[1]),b=nm(m[2]),c=m[3]?nm(m[3]):null,u=(m[4]||"").toLowerCase();return{a:a,b:b,c:c,u:u}}
function up(x){return Math.ceil(x-1e-9)}
function waLink(t){var w=SH.wa||"https://wa.me/";return w+(w.indexOf("?")>-1?"&":"?")+"text="+encodeURIComponent(t)}
function rowsHtml(rows,tot,note){return'<table class="ctab">'+rows.map(function(r){return'<tr><td>'+r[0]+'</td><td>'+r[1]+'</td></tr>'}).join("")+'<tr class="tot"><td>Итого'+(note?' <small>('+note+')</small>':'')+'</td><td>'+(tot?money(tot):"по запросу")+'</td></tr></table>'}
function waText(title,lines,tot){return"Здравствуйте! Расчёт на сайте AquaPrice ("+title+"):\n"+lines.join("\n")+(tot?"\nПримерная сумма: "+money(tot):"")+"\nПодскажите, пожалуйста, цену и наличие."}
var ct=$("#calc-terrace");
if(ct){db().then(function(all){
 var boards=all.filter(function(p){return p.c==="Террасная доска"&&dm(p.n)&&dm(p.n).c}),lags=all.filter(function(p){return p.c==="Лаги, балясины, рейки"&&/^Лага/.test(p.n)&&dm(p.n)});
 var kl=all.filter(function(p){return p.n==="Кляймер пластиковый"})[0],sh=all.filter(function(p){return p.n==="Шурупы"})[0];
 var bases=[],bm={};boards.forEach(function(p){var b=p.n.split(",")[0];if(!bm[b]){bm[b]=[];bases.push(b)}bm[b].push(p)});
 var sb=$("#ct-board"),sc=$("#ct-color"),sl=$("#ct-lag");
 sb.innerHTML=bases.map(function(b,i){return'<option value="'+i+'">'+esc(b)+'</option>'}).join("");
 sl.innerHTML=lags.map(function(p,i){return'<option value="'+i+'">'+esc(p.n)+'</option>'}).join("");
 function colors(){sc.innerHTML=bm[bases[sb.value]].map(function(p,i){return'<option value="'+i+'">'+esc(p.n.split(",").slice(1).join(",").trim()||"—")+'</option>'}).join("")}
 var last=null;
 function calc(){var A=nm($("#ct-a").value)||0,B=nm($("#ct-b").value)||0,step=nm($("#ct-step").value),res=nm($("#ct-res").value);
  var bp=bm[bases[sb.value]][sc.value||0],lp=lags[sl.value||0];if(!bp||!lp||A<=0||B<=0){$("#ct-out").innerHTML="";return}
  var d=dm(bp.n),w=d.a/1000,len=d.u==="мм"?d.c/1000:d.c,gap=.005;
  var area=A*B,nb=up(area*(1+res)/(len*(w+gap)));
  var ld=dm(lp.n),ll=ld.u==="мм"?ld.c/1000:ld.c,lines=Math.floor(A/step)+1,nl=up(lines*B/ll*1.05);
  var nk=up(area/(step*(w+gap))*1.05),rows=[],tot=0,lines2=[],items={},unk=false;
  function add(t,q,p){var sum=p?p.p*q:0;if(p&&p.p)tot+=sum;else unk=true;rows.push([esc(t)+' — '+q+' шт'+(p&&p.p?' × '+money(p.p):''),p&&p.p?money(sum):'по запросу']);lines2.push('• '+t+': '+q+' шт');if(p)items[p.i]=(items[p.i]||0)+q}
  add("Террасная доска "+bp.n.replace(/^Террасная доска\s*/,""),nb,bp);add("Лага "+lp.n.replace(/^Лага\s*/,""),nl,lp);
  if(kl)add("Кляймеры пластиковые",nk,kl);if(sh)add("Шурупы",nk,sh);
  $("#ct-out").innerHTML='<p><b>'+(Math.round(area*10)/10)+' м²</b> · запас '+Math.round(res*100)+'%</p>'+rowsHtml(rows,tot,unk?"без позиций по запросу":"")+'<p class="mut">Расчёт приблизительный: не учитывает подрезку под углами и ступени. Точный расчёт подтвердит менеджер.</p><button class="btn" id="ct-add" type="button">Добавить в корзину</button> <a class="btn alt" id="ct-wa" target="_blank" rel="noopener" href="'+waLink(waText("террасная доска, "+A+"×"+B+" м",lines2,tot))+'">Отправить расчёт в WhatsApp</a>';
  last=items}
 sb.addEventListener("change",function(){colors();calc()});
 ["ct-a","ct-b"].forEach(function(i){$("#"+i).addEventListener("input",calc)});["ct-color","ct-lag","ct-step","ct-res"].forEach(function(i){$("#"+i).addEventListener("change",calc)});
 ct.addEventListener("click",function(e){if(e.target.id==="ct-add"&&last){var c=getCart();for(var i in last)c[i]=(c[i]||0)+last[i];setCart(c);e.target.textContent="✓ Добавлено"}});
 colors();calc()})}
var cp=$("#calc-panels");
if(cp){db().then(function(all){
 var CATS=["Стеновые панели (листы)","Реечные панели","3D-панели","Декоративные панели","Гибкий камень"];
 var ps=all.filter(function(p){return CATS.indexOf(p.c)>-1&&p.r&&dm(p.n)}),opts="";
 CATS.forEach(function(c){var g=ps.filter(function(p){return p.c===c});if(!g.length)return;opts+='<optgroup label="'+esc(c)+'">'+g.map(function(p){return'<option value="'+ps.indexOf(p)+'">'+esc(p.n)+' — '+(p.p?money(p.p):"цена по запросу")+'</option>'}).join("")+'</optgroup>'});
 $("#cp-panel").innerHTML=opts;var last=null;
 function pa(p){var d=dm(p.n),a=d.a,b=d.b;if(d.c){a=d.b;b=d.c}return a*b/1e6}
 function calc(){var A=nm($("#cp-a").value)||0,B=nm($("#cp-b").value)||0,op=nm($("#cp-open").value)||0,res=nm($("#cp-res").value),p=ps[$("#cp-panel").value];
  var area=Math.max(0,A*B-op);if(!p||area<=0){$("#cp-out").innerHTML="";return}
  var n=up(area*(1+res)/pa(p)),rows=[],tot=p.p?p.p*n:0;
  rows.push([esc(p.n)+' — '+n+' шт'+(p.p?' × '+money(p.p):''),p.p?money(tot):'по запросу']);
  $("#cp-out").innerHTML='<p><b>'+(Math.round(area*10)/10)+' м²</b> к отделке · запас '+Math.round(res*100)+'%</p>'+rowsHtml(rows,tot,"")+'<p class="mut">Профили, уголки и клей подберёт менеджер под выбранную панель. Расчёт приблизительный.</p><button class="btn" id="cp-add" type="button"'+(p.p?'':' hidden')+'>Добавить в корзину</button> <a class="btn alt" target="_blank" rel="noopener" href="'+waLink(waText("стеновые панели, стена "+A+"×"+B+" м",["• "+p.n+": "+n+" шт"],tot))+'">Отправить расчёт в WhatsApp</a>';
  last={i:p.i,n:n}}
 ["cp-a","cp-b","cp-open"].forEach(function(i){$("#"+i).addEventListener("input",calc)});["cp-panel","cp-res"].forEach(function(i){$("#"+i).addEventListener("change",calc)});
 cp.addEventListener("click",function(e){if(e.target.id==="cp-add"&&last){var c=getCart();c[last.i]=(c[last.i]||0)+last.n;setCart(c);e.target.textContent="✓ Добавлено"}});
 calc()})}
})();

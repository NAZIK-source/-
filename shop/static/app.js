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
function badge(){var n=0,c=getCart();for(var k in c)n+=c[k];$("#cc").textContent=n}
badge();
document.addEventListener("click",function(ev){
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
 return db().then(function(a){var r=a.filter(function(p){var s=(p.n+" "+p.b+" "+p.c).toLowerCase();return q.every(function(w){return s.indexOf(w)>-1})});return lim?r.slice(0,lim):r})}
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
  var b=$$('input[name=b]:checked').map(function(x){return x.value}),mn=parseFloat($("#pmin").value)||0,mx=parseFloat($("#pmax").value)||1e12,st=$("#instock").checked,so=$("#sort").value;
  var P=function(c){return+c.dataset.p||1e12};var v=base.filter(function(c){var p=+c.dataset.p;return(!b.length||b.indexOf(c.dataset.b)>-1)&&p>=mn&&p<=mx&&(!st||+c.dataset.s>0)});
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
  var b=$(".pdp .add.big[data-add]");if(b)b.dataset.add=d.id;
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

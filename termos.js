/* Termos e Condições — janela única, compartilhada pela vitrine, pela tela
   de Comprar/pagamento e pela Minha coleção. Abre por cima da tela atual
   (sem navegar para a página inicial) e fechar volta para onde a pessoa
   estava, com sacola/formulário intactos. Texto nos 3 idiomas, sem duplicar. */
(function(){
  if(document.getElementById("tc"))return;
  var st=document.createElement("style");st.textContent="\n/* ===== Termos e Condi\u00e7\u00f5es (tela pr\u00f3pria, aberta pelo link do rodap\u00e9) ===== */\nfooter .tc-line{margin:14px 0 0}\nfooter .tc-open{\n  display:inline-block;padding:6px 2px;border:0;border-bottom:1px solid rgba(180,63,120,.45);background:none;cursor:pointer;\n  font:500 .72rem/1.2 Poppins,system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#a03369;\n  transition:color .2s,border-color .2s;-webkit-tap-highlight-color:transparent;\n}\nfooter .tc-open:hover,footer .tc-open:focus-visible{color:#6f1f4a;border-color:#6f1f4a}\nhtml.tc-lock,html.tc-lock body{overflow:hidden}\n.tc{\n  position:fixed;inset:0;z-index:500;display:flex;align-items:center;justify-content:center;\n  padding:max(14px,env(safe-area-inset-top,0px)) 14px max(14px,env(safe-area-inset-bottom,0px));\n  background:rgba(60,20,40,.5);animation:tcFade .22s ease-out;\n}\n.tc[hidden]{display:none}\n.tc-card{\n  --tc-ink:#2a1a22;--tc-mut:#80606f;--tc-deep:#b43f78;--tc-line:rgba(190,80,125,.2);\n  display:flex;flex-direction:column;width:min(720px,100%);max-height:100%;overflow:hidden;\n  background:#fffcfe;border:1px solid var(--tc-line);border-radius:26px;\n  box-shadow:0 40px 90px -30px rgba(120,30,75,.65);color:var(--tc-ink);\n  font:400 16px/1.5 Poppins,system-ui,sans-serif;animation:tcRise .3s cubic-bezier(.2,.7,.2,1);\n}\n.tc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex:none;padding:26px 24px 18px 34px;border-bottom:1px solid var(--tc-line);background:linear-gradient(180deg,#fff7fb,#fffcfe)}\n.tc-ttl{min-width:0}\n.tc-kicker{display:block;margin:0 0 6px;font:500 .66rem/1 Poppins,system-ui,sans-serif;letter-spacing:.3em;text-transform:uppercase;color:var(--tc-deep)}\n.tc-head h2{margin:0;font:600 clamp(1.6rem,5vw,2.15rem)/1.1 \"Cormorant Garamond\",\"Playfair Display\",Georgia,serif;color:var(--tc-ink);letter-spacing:.01em}\n.tc-x{display:grid;place-items:center;flex:none;width:42px;height:42px;padding:0;border:0;border-radius:50%;background:none;color:var(--tc-ink);cursor:pointer;transition:background .2s,color .2s}\n.tc-x:hover,.tc-x:focus-visible{background:rgba(211,106,149,.14);color:var(--tc-deep)}\n.tc-x svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}\n.tc-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:8px 34px calc(30px + env(safe-area-inset-bottom,0px))}\n.tc-sec{display:grid;grid-template-columns:38px minmax(0,1fr);column-gap:16px;padding:26px 0;border-bottom:1px solid var(--tc-line)}\n.tc-sec:last-of-type{border-bottom:0}\n.tc-num{\n  display:grid;place-items:center;width:38px;height:38px;border-radius:50%;\n  border:1px solid rgba(211,106,149,.5);background:rgba(211,106,149,.08);color:var(--tc-deep);\n  font:600 1.15rem/1 \"Cormorant Garamond\",\"Playfair Display\",Georgia,serif;\n}\n.tc-sec h3{margin:6px 0 12px;font:600 1.3rem/1.25 \"Cormorant Garamond\",\"Playfair Display\",Georgia,serif;color:var(--tc-deep);letter-spacing:.01em}\n.tc-sec p{margin:0 0 12px;font-size:.92rem;line-height:1.8;color:#4a2a38}\n.tc-sec p:last-child{margin-bottom:0}\n.tc-sec a{color:var(--tc-deep);font-weight:600;text-decoration:underline;text-underline-offset:3px}\n.tc-acoes{display:flex;flex-direction:column;gap:10px;width:100%;max-width:290px;margin:14px auto 0}\n.tc-wa,.tc-fim{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:13px 18px;border-radius:999px;cursor:pointer;font:600 .92rem/1.2 Poppins,system-ui,sans-serif;letter-spacing:.03em;text-decoration:none;transition:background .2s,color .2s,border-color .2s}\n.tc-wa{border:1px solid var(--tc-deep);background:var(--tc-deep);color:#fff}\n.tc-wa:hover,.tc-wa:focus-visible{background:#a03369;border-color:#a03369}\n.tc-wa svg{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}\n.tc-fim{border:1px solid rgba(211,106,149,.5);background:none;color:var(--tc-deep)}\n.tc-fim:hover,.tc-fim:focus-visible{background:rgba(211,106,149,.1)}\n.tc :focus-visible{outline:2px solid var(--tc-deep);outline-offset:2px}\n@keyframes tcFade{from{opacity:0}to{opacity:1}}\n@keyframes tcRise{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}\n@media (max-width:560px){\n  .tc{padding:10px}\n  .tc-card{border-radius:22px}\n  .tc-head{padding:22px 14px 14px 22px}\n  .tc-body{padding:4px 22px calc(26px + env(safe-area-inset-bottom,0px))}\n  .tc-sec{grid-template-columns:1fr;row-gap:10px;padding:22px 0}\n  .tc-num{width:34px;height:34px;font-size:1.05rem}\n  .tc-sec h3{margin:0 0 10px;font-size:1.22rem}\n}\n@media (prefers-reduced-motion:reduce){.tc,.tc-card{animation:none}}\n";document.head.appendChild(st);
  document.body.insertAdjacentHTML("beforeend","<div class=\"tc\" id=\"tc\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"tcTitle\" hidden>\n  <div class=\"tc-card\">\n    <header class=\"tc-head\">\n      <div class=\"tc-ttl\"><span class=\"tc-kicker\">Pretty Poison</span><h2 id=\"tcTitle\">Termos e Condi\u00e7\u00f5es</h2></div>\n      <button class=\"tc-x\" id=\"tcX\" type=\"button\" aria-label=\"Fechar\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M6 6l12 12M18 6L6 18\"/></svg></button>\n    </header>\n    <div class=\"tc-body\" id=\"tcBody\"></div>\n  </div>\n</div>");
})();

/* Termos e Condições: texto nos 3 idiomas do site, aberto por um link no fim do rodapé */
(function(){
  var tc=document.getElementById("tc"),body=document.getElementById("tcBody"),titulo=document.getElementById("tcTitle");
  var x=document.getElementById("tcX"),foot=document.querySelector("footer");
  if(!tc||!body)return;

  var T={
    pt:{abrir:"Termos e Condições",fechar:"Fechar",wa:"WhatsApp",falar:"Falar no WhatsApp",msg:"Olá! Vim pelo site da Pretty Poison e tenho uma dúvida.",s:[
      ["Política de Compra e Disponibilização dos Produtos",[
        "Após a confirmação do pagamento, o produto adquirido será disponibilizado digitalmente ao comprador por meio de um link para download.",
        "O áudio também ficará registrado na seção “Minha Coleção”, onde o cliente poderá acessá-lo e realizar o download."]],
      ["Prazo para Download",[
        "Após a disponibilização do produto, o comprador terá o prazo de 48 horas para realizar o download do áudio adquirido.",
        "Após esse período, o link de download ficará indisponível. Portanto, recomendamos que o cliente realize o download dentro do prazo estabelecido e salve o arquivo em seu dispositivo pessoal, garantindo que possa acessá-lo posteriormente."]],
      ["Política de Reembolso e Problemas com a Compra",[
        "Por se tratarem de produtos digitais, disponibilizados para download após a confirmação do pagamento, as compras são consideradas definitivas, não sendo realizados reembolsos por desistência, arrependimento ou insatisfação pessoal, ressalvadas as hipóteses previstas na legislação aplicável.",
        "Em casos de cobrança duplicada, falhas na confirmação do pagamento, problemas na disponibilização do produto ou outras dificuldades relacionadas à compra, o cliente deverá entrar em contato diretamente com a Pretty Poison por meio do {wa} para que a situação seja analisada e devidamente solucionada."]],
      ["Natureza dos Áudios Subliminares",[
        "Os áudios subliminares disponibilizados pela Pretty Poison são ferramentas de autoafirmação desenvolvidas com o propósito de auxiliar processos de autoconhecimento, fortalecimento pessoal e reprogramação mental.",
        "Seu conteúdo possui caráter complementar e não constitui tratamento, diagnóstico ou orientação médica ou psicológica.",
        "Em nenhuma circunstância os áudios devem ser utilizados como substitutos de tratamentos, medicamentos, acompanhamento profissional ou orientações de profissionais da área da saúde."]]
    ]},
    en:{abrir:"Terms & Conditions",fechar:"Close",wa:"WhatsApp",falar:"Chat on WhatsApp",msg:"Hi! I came from the Pretty Poison website and I have a question.",s:[
      ["Purchase and Product Delivery Policy",[
        "After payment is confirmed, the product you purchased will be delivered digitally through a download link.",
        "The audio will also be saved in the “My collection” section, where you can access it and download it."]],
      ["Download Period",[
        "Once the product is made available, you have 48 hours to download the audio you purchased.",
        "After this period, the download link will no longer be available. We therefore recommend that you download the audio within the stated period and save the file on your personal device, so you can access it later."]],
      ["Refund Policy and Purchase Issues",[
        "As these are digital products, made available for download after payment is confirmed, purchases are final. No refunds are given for withdrawal, change of mind or personal dissatisfaction, except in the cases provided for by applicable law.",
        "In cases of duplicate charges, payment confirmation failures, problems with the delivery of the product or other difficulties related to your purchase, please contact Pretty Poison directly via {wa} so the situation can be reviewed and properly resolved."]],
      ["Nature of the Subliminal Audios",[
        "The subliminal audios offered by Pretty Poison are self-affirmation tools developed to support self-knowledge, personal strengthening and mental reprogramming.",
        "Their content is complementary and does not constitute treatment, diagnosis, or medical or psychological advice.",
        "Under no circumstances should the audios be used as a substitute for treatment, medication, professional care or the guidance of healthcare professionals."]]
    ]},
    es:{abrir:"Términos y Condiciones",fechar:"Cerrar",wa:"WhatsApp",falar:"Hablar por WhatsApp",msg:"¡Hola! Vengo del sitio de Pretty Poison y tengo una duda.",s:[
      ["Política de Compra y Entrega de los Productos",[
        "Tras la confirmación del pago, el producto adquirido se entregará de forma digital al comprador mediante un enlace de descarga.",
        "El audio también quedará registrado en la sección «Mi colección», donde el cliente podrá acceder a él y descargarlo."]],
      ["Plazo de Descarga",[
        "Una vez disponible el producto, el comprador tendrá un plazo de 48 horas para descargar el audio adquirido.",
        "Transcurrido ese plazo, el enlace de descarga dejará de estar disponible. Por ello, recomendamos que el cliente realice la descarga dentro del plazo establecido y guarde el archivo en su dispositivo personal, para poder acceder a él posteriormente."]],
      ["Política de Reembolso y Problemas con la Compra",[
        "Al tratarse de productos digitales, disponibles para descarga tras la confirmación del pago, las compras se consideran definitivas y no se realizan reembolsos por desistimiento, arrepentimiento o insatisfacción personal, salvo en los supuestos previstos por la legislación aplicable.",
        "En caso de cobro duplicado, fallos en la confirmación del pago, problemas en la entrega del producto u otras dificultades relacionadas con la compra, el cliente deberá ponerse en contacto directamente con Pretty Poison por {wa} para que la situación sea analizada y resuelta debidamente."]],
      ["Naturaleza de los Audios Subliminales",[
        "Los audios subliminales que ofrece Pretty Poison son herramientas de autoafirmación desarrolladas con el propósito de apoyar procesos de autoconocimiento, fortalecimiento personal y reprogramación mental.",
        "Su contenido tiene carácter complementario y no constituye tratamiento, diagnóstico ni orientación médica o psicológica.",
        "En ninguna circunstancia deben utilizarse los audios como sustituto de tratamientos, medicamentos, acompañamiento profesional ni orientaciones de profesionales de la salud."]]
    ]}
  };

  /* gatilhos: botão já presente na tela (Comprar/Coleção) ou link criado
     no fim do rodapé (vitrine). Abrir nunca navega: a janela fica por cima
     da tela atual e fechar volta exatamente para onde a pessoa estava. */
  var gatilhos=[].slice.call(document.querySelectorAll("[data-termos-open]"));
  if(!gatilhos.length&&foot){
    var linha=document.createElement("p");linha.className="tc-line";
    var b=document.createElement("button");b.type="button";b.className="tc-open";
    b.setAttribute("aria-haspopup","dialog");b.textContent="Termos e Condições";
    linha.appendChild(b);foot.appendChild(linha);gatilhos=[b];
  }
  gatilhos.forEach(function(g){g.setAttribute("aria-haspopup","dialog")});
  if(gatilhos.length&&!document.getElementById("tcOpen"))gatilhos[0].id="tcOpen";
  var abrirBtn=gatilhos[0];

  function idioma(){
    var l="";
    try{l=localStorage.getItem("pp_lang")||""}catch(e){}
    l=(l||document.documentElement.getAttribute("lang")||"pt").toLowerCase().slice(0,2);
    return T[l]?l:"pt";
  }
  function esc(t){return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}
  function numeral(n){return String(n)}
  function render(){
    var d=T[idioma()],wa="https://wa.me/"+(window.WHATSAPP||"5511932716435");
    gatilhos.forEach(function(g){g.textContent=g.hasAttribute("data-termos-open")?d.abrir.toUpperCase():d.abrir});titulo.textContent=d.abrir;x.setAttribute("aria-label",d.fechar);
    var h="";
    d.s.forEach(function(sec,i){
      h+='<section class="tc-sec"><span class="tc-num" aria-hidden="true">'+numeral(i+1)+'</span><div><h3>'+esc(sec[0])+'</h3>';
      sec[1].forEach(function(p){
        h+="<p>"+esc(p).replace("{wa}",'<a href="'+wa+'" target="_blank" rel="noopener">'+d.wa+"</a>")+"</p>";
      });
      h+="</div></section>";
    });
    h+='<div class="tc-acoes"><a class="tc-wa" href="'+wa+'?text='+encodeURIComponent(d.msg)+'" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.8L4 20z"/><path d="M9.2 9.1c.2 2.6 2.7 5.1 5.5 5.6l1-1.3-1.9-.9-.8.6c-.9-.4-1.6-1.1-2-2l.6-.8-.9-1.9-1.5.7z"/></svg><span>'+esc(d.falar)+'</span></a><button class="tc-fim" id="tcFim" type="button">'+esc(d.fechar)+"</button></div>";
    body.innerHTML=h;
    var fim=document.getElementById("tcFim");if(fim)fim.addEventListener("click",function(){fechar(true)});
  }
  var voltar=null;
  function abrir(){
    render();
    if(typeof window.fechaMenu==="function")window.fechaMenu();
    voltar=document.activeElement;
    tc.hidden=false;document.documentElement.classList.add("tc-lock");
    body.scrollTop=0;x.focus({preventScroll:true});
  }
  function fechar(foco){
    if(tc.hidden)return;
    tc.hidden=true;document.documentElement.classList.remove("tc-lock");
    if(foco&&voltar&&voltar.focus)voltar.focus({preventScroll:true});
  }
  gatilhos.forEach(function(g){g.addEventListener("click",abrir)});
  x.addEventListener("click",function(){fechar(true)});
  tc.addEventListener("click",function(e){if(e.target===tc)fechar(true)});
  document.addEventListener("keydown",function(e){
    if(tc.hidden)return;
    if(e.key==="Escape"){e.stopPropagation();fechar(true);return}
    if(e.key==="Tab"){ /* mantém o foco dentro da tela */
      var f=[].slice.call(tc.querySelectorAll("a[href],button:not([disabled])"));
      if(!f.length)return;
      var a=f[0],z=f[f.length-1];
      if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}
      else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}
    }
  },true);
  if(window.MutationObserver)new MutationObserver(render).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  render();
})();

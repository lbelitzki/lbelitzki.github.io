"use strict";
/* Site 045NAFOTO. Os dados vêm da mesma planilha "Site 045". */
const CONFIG = {
  whatsapp: "5545991150045",
  mensagemWhats: "Olá! Vi o mapa de pontos da 045NAFOTO e tenho uma dúvida.",
  site: "https://045nafoto.com.br",
  planilha: "10J-YHGc--YTPcZNDob7kER51gTkqq_QEPx5f6nUt2iI",
  abaPontos: "Pontos",
  abaGrupos: "Grupos",
  cores: ["#1d6fd1","#0ea5e9","#1e3a8a","#38bdf8","#2563eb","#0369a1","#60a5fa"],
  analytics: "G-89ZF0WVMVH",   // código do Google Analytics (G-XXXXXXXXXX); vazio = sem estatística
  metaPixel: "1744626727374606",   // Pixel da Meta; vazio = desligado
  regiao: "na BR-277",
  horario: { dias: [0], inicio: "08:00", fim: "11:00" }   // usado quando a planilha deixa dias/horário em branco
};
let GRUPOS = {}, PONTOS = [], ALBUNS = [], falhou = false;

// Segurança: só aceita link de álbum da própria loja. Se alguém trocar o link na planilha, o botão some.
function linkDaLoja(u){ try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)(045nafoto\.com\.br|banlek\.com)$/.test(x.hostname); } catch { return false; } }

function lerCSV(txt){
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < txt.length; i++){
    const ch = txt[i];
    if (q){ if (ch === '"'){ if (txt[i+1] === '"'){ cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ","){ row.push(cell); cell = ""; }
    else if (ch === "\n"){ row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length){ row.push(cell); rows.push(row); }
  return rows;
}
const semAcento = t => (t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const slug = t => semAcento(t).replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
function lerDias(t){
  const mapa = { dom:0, seg:1, ter:2, qua:3, qui:4, sex:5, sab:6 };
  const d = [...new Set(semAcento(t).split(/[\s,;\/]+|\be\b/).map(x => mapa[x.slice(0,3)]).filter(x => x !== undefined))];
  return d.sort();
}
function lerHora(t){
  const m = (t||"").match(/(\d{1,2})\s*[:h]\s*(\d{2})?/i);
  return m ? `${m[1].padStart(2,"0")}:${m[2]||"00"}` : null;
}
function lerCoord(t){
  const m = (t||"").match(/(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)/);
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
}

const espera = ms => new Promise(r => setTimeout(r, ms));
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
const guardado = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
// O Google recusa quando chegam leituras demais ao mesmo tempo. Espera um pouco e tenta de novo; se não der, usa a última cópia guardada no aparelho.
async function lerAba(aba){
  const chave = "045-" + aba, copia = guardado(chave);
  for (let n = 0; n < (copia ? 2 : 4); n++){
    if (n) await espera(500 * n * n + Math.random() * 600);
    try {
      const r = await fetch(`https://docs.google.com/spreadsheets/d/${CONFIG.planilha}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(aba)}&t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) continue;
      const txt = await r.text();
      guardar(chave, txt);
      return lerCSV(txt);
    } catch (_) {}
  }
  if (!copia) throw new Error("Sem dados: " + aba);
  return lerCSV(copia);
}

// Aba "Calendário": diz, dia a dia, se a equipe vai fotografar. Data que não está nela segue os dias de cada ponto.
let CALENDARIO = {};
const chaveDia = d => `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
const regraDo = d => CALENDARIO[chaveDia(d)] || null;
const costumeiros = d => PONTOS.filter(p => p.horario.dias.includes(d.getDay()));
function pontosDo(d){   // sábado ou feriado marcado: vão os pontos daquele dia da semana ou, se nenhum tiver, todos
  const c = regraDo(d), ps = costumeiros(d);
  return !c ? ps : !c.vai ? [] : ps.length ? ps : PONTOS;
}
function canceladoEm(d){   // domingo desmarcado sempre avisa; os outros dias, só com motivo ou recado
  const c = regraDo(d);
  return c && !c.vai && (c.motivo || c.recado || (d.getDay() === 0 && costumeiros(d).length)) ? c : null;
}
const feriadoEm = d => (regraDo(d) || {}).feriado || "";
async function carregarCalendario(){
  const tab = porCabecalho(await lerAba("Calendário").catch(() => []));
  if (!tab.length || !("vamos fotografar" in tab[0])) return;   // aba não existe: o Google devolve a primeira aba
  const hoje = agoraBR().date;
  for (const o of tab){
    const d = lerData(campo(o,"data"), hoje); if (!d) continue;
    const m = semAcento(campo(o,"motivo"));
    CALENDARIO[chaveDia(d)] = { d, vai: ativo(o["vamos fotografar"]), motivo: m, chuva: !m || m.startsWith("chuva"), recesso: m.startsWith("recesso"),
      recado: esc2(campo(o,"recado")), feriado: esc2(campo(o,"feriado").replace(/\s*\(.*\)\s*$/, "")) };
  }
}

async function carregarPontos(){
  const [[cab, ...linhas], tabGrupos] = await Promise.all([lerAba(CONFIG.abaPontos), lerAba(CONFIG.abaGrupos).catch(() => [[]])]);
  const esc = t => t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const grupos = {};
  const novoGrupo = nome => ({ nome, cor: CONFIG.cores[Object.keys(grupos).length % CONFIG.cores.length], ultimoAlbum: null });
  for (const l of tabGrupos.slice(1)){
    const nome = esc((l[0] || "").trim()); if (!nome) continue;
    const g = slug(nome); grupos[g] = novoGrupo(nome);
    const url = (l[1] || "").trim();
    if (linkDaLoja(url)) grupos[g].ultimoAlbum = { url: esc(url), data: esc((l[2] || "").trim()), chamada: esc((l[3] || "").trim()) };
  }
  const col = nome => cab.findIndex(h => semAcento(h).startsWith(semAcento(nome)));
  const C = { ativo: col("ativo"), nome: col("nome"), grupo: col("grupo"), dias: col("dias"), ini: col("inicio"), fim: col("fim"),
              coord: col("coord"), desc: col("descri"), foto: col("foto") };
  const v = (l, k) => C[k] >= 0 ? esc((l[C[k]] || "").trim()) : "";
  const pontos = [], ids = {};
  for (const l of linhas){
    const nome = v(l,"nome"); if (!nome) continue;
    if (!/^(true|verdadeiro|sim|x|1)$/i.test(v(l,"ativo"))) continue;
    const c = lerCoord(v(l,"coord")); if (!c) continue;
    const gNome = v(l,"grupo") || nome, g = slug(gNome);
    if (!grupos[g]) grupos[g] = novoGrupo(gNome);
    let id = slug(nome); if (ids[id]) id += "-" + (++ids[id]); else ids[id] = 1;
    const dias = lerDias(v(l,"dias"));
    pontos.push({ id, grupo: g, nome, lat: c[0], lng: c[1], descricao: v(l,"desc"), foto: esc(imgUrl(v(l,"foto").replace(/&amp;/g,"&"))),
      horario: { dias: dias.length ? dias : CONFIG.horario.dias, inicio: lerHora(v(l,"ini")) || CONFIG.horario.inicio, fim: lerHora(v(l,"fim")) || CONFIG.horario.fim } });
  }
  ALBUNS = Object.values(grupos).map(g => g.ultimoAlbum).filter(Boolean);   // o último álbum continua no site mesmo sem ponto ativo
  for (const g of Object.keys(grupos)) if (!pontos.some(p => p.grupo === g)) delete grupos[g];
  GRUPOS = grupos; PONTOS = pontos;
}

const AGORA = () => new Date();
const DIAS = ["domingo","segunda","terça","quarta","quinta","sexta","sábado"];
const DIAS_PL = ["Domingos","Segundas","Terças","Quartas","Quintas","Sextas","Sábados"];
const $ = s => document.querySelector(s);
const hora = h => h.replace(":00","h").replace(/^0/,"").replace(/:(\d\d)$/,"h$1");
const horarioDe = p => p.horario || CONFIG.horario;
const albumDe = p => GRUPOS[p.grupo].ultimoAlbum;
const textoHorario = p => { const h = horarioDe(p); return `${[...h.dias].sort((x,y)=>(x+6)%7-(y+6)%7).map(d=>DIAS_PL[d]).join(" e ")}, ${hora(h.inicio)} às ${hora(h.fim)}`; };

function agoraBR(){
  const parts = new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(AGORA());
  const g = t => parts.find(x=>x.type===t).value;
  const wd = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(g("weekday"));
  return { wd, min: (+g("hour")%24)*60 + +g("minute"), date: new Date(+g("year"), +g("month")-1, +g("day")) };
}
const toMin = t => { const [h,m] = t.split(":").map(Number); return h*60+m; };
function status(p){
  const h = horarioDe(p), n = agoraBR();
  if (h.dias.includes(n.wd) && n.min >= toMin(h.inicio) && n.min < toMin(h.fim)) return { live:true, txt:"Fotografando agora" };
  for (let i=0;i<8;i++){
    const wd = (n.wd+i)%7;
    if (!h.dias.includes(wd)) continue;
    if (i===0 && n.min >= toMin(h.inicio)) continue;
    const d = new Date(n.date); d.setDate(d.getDate()+i);
    const quando = i===0 ? "hoje" : i===1 ? "amanhã" : `${DIAS[wd]}, ${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}`;
    return { live:false, txt:`Próxima vez: ${quando}, ${hora(h.inicio)}` };
  }
  return { live:false, txt:"" };
}

const linkPonto = p => location.href.split(/[?#]/)[0] + "?ponto=" + p.id;
const rota = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
const waze = p => `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`;
const ico = {
  cam:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  clock:'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  nav:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M3 11l18-8-8 18-2-8z"/></svg>',
  share:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
  img:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>'
};

const MESES = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
// Imagem: link do Google Drive (compartilhado), link direto de imagem, ou nome de arquivo da pasta img/ do GitHub
function imgUrl(t){
  t = (t||"").trim(); if (!t) return "";
  const id = (t.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([\w-]{20,})/) || [])[1];
  if (id) return "https://drive.google.com/thumbnail?id=" + id + "&sz=w1200";
  if (/^https?:\/\//i.test(t)) return t;
  return "img/" + t.replace(/^\/+|^img\//g, "");
}
const esc2 = t => (t||"").trim().replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const ehLink = t => /^https?:\/\//i.test((t||"").trim());
const ativo = t => /^(true|verdadeiro|sim|x|1)$/i.test((t||"").trim());
let EVENTOS = [], EQUIPE = [], AJUDA = [], PORTFOLIO = [];

function lerData(t, hoje){
  const m = (t||"").match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/); if (!m) return null;
  let ano = m[3] ? +m[3] : hoje.getFullYear(); if (ano < 100) ano += 2000;
  let d = new Date(ano, +m[2]-1, +m[1]);
  if (!m[3] && d < hoje) d = new Date(ano+1, +m[2]-1, +m[1]);
  return d;
}
function porCabecalho(tab){
  const [cab, ...linhas] = tab; if (!cab) return [];
  const chaves = cab.map(h => semAcento(h));
  return linhas.map(l => { const o = {}; chaves.forEach((k,i) => o[k] = (l[i]||"").trim()); return o; });
}
const campo = (o, ...nomes) => { for (const n of nomes){ const k = Object.keys(o).find(k => k.startsWith(n)); if (k && o[k]) return o[k]; } return ""; };

async function carregarExtras(){
  const hoje = agoraBR().date;
  const [ev, eq, aj, pf] = await Promise.all(["Eventos","Equipe","Ajuda","Portfolio"].map(a => lerAba(a).catch(() => [])));
  PORTFOLIO = porCabecalho(pf).filter(o => campo(o,"evento") && ativo(campo(o,"ativo"))).map(o => ({
    nome: esc2(campo(o,"evento")), data: lerData(campo(o,"data"), hoje), org: esc2(campo(o,"organizador")),
    cidade: esc2(campo(o,"cidade")), cat: esc2(campo(o,"categoria"))
  })).filter(e => e.data).sort((a,b) => b.data - a.data);
  EVENTOS = porCabecalho(ev).filter(o => campo(o,"evento") && ativo(campo(o,"ativo"))).map(o => ({
    nome: esc2(campo(o,"evento")), data: lerData(campo(o,"data"), hoje), ini: lerHora(campo(o,"inicio")), fim: lerHora(campo(o,"fim")),
    local: esc2(campo(o,"local")), cidade: esc2(campo(o,"cidade")), cat: esc2(campo(o,"categoria")), desc: esc2(campo(o,"descri")),
    link: ehLink(campo(o,"link")) ? esc2(campo(o,"link")) : "", img: esc2(imgUrl(campo(o,"imagem")))
  })).filter(e => e.data && e.data >= hoje).sort((a,b) => a.data - b.data || (a.ini||"").localeCompare(b.ini||""));
  EQUIPE = porCabecalho(eq).filter(o => campo(o,"nome") && ativo(campo(o,"ativo"))).map(o => {
    const ig = campo(o,"instagram");
    const user = ig.replace(/^https?:\/\/(www\.)?instagram\.com\//i,"").replace(/^@/,"").replace(/[/?].*$/,"");
    return { nome: esc2(campo(o,"nome")), funcao: esc2(campo(o,"funcao")), sobre: esc2(campo(o,"sobre")), foto: esc2(imgUrl(campo(o,"foto"))),
             ig: user ? { user: esc2(user), url: "https://instagram.com/" + encodeURIComponent(user) } : null };
  });
  AJUDA = porCabecalho(aj).filter(o => campo(o,"titulo")).map(o => ({ tipo: semAcento(campo(o,"tipo")), titulo: esc2(campo(o,"titulo")), texto: esc2(campo(o,"texto")) }));
}

const ddmm = d => `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}`;
const faixa = (i,f) => i ? hora(i) + (f ? " às " + hora(f) : "") : "";
const mapsBusca = q => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
const waLink = txt => `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(txt)}`;

/* =====================================================================
   TELAS
   ===================================================================== */
const sv = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ic = {
  nuvem: sv('<path d="M7 15a4 4 0 0 1-.3-8A5.500 5.500 0 0 1 17.300 8 3.500 3.500 0 0 1 17 15z"/><path d="M8 18l-1 3M12.500 18l-1 3M17 18l-1 3"/>'),
  seta: sv('<path d="M9 5l7 7-7 7"/>'), rota: sv('<path d="M3 11l18-8-8 18-2-8z"/>'),
  partilha: sv('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.800 4M15.4 6.500l-6.800 4"/>'),
  camera: sv('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>'),
  mapa: sv('<path d="M12 21s-7-6.200-7-11.500A7 7 0 0 1 19 9.500C19 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>'),
  agenda: sv('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
  album: sv('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  equipe: sv('<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.6-3.600 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500"/><path d="M16 5.200a3.200 3.200 0 0 1 0 5.800M18 14.800c2 .7 3.200 2.400 3.500 5.200"/>'),
  ajuda: sv('<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.600 2.200c-.8.400-1.100.900-1.100 1.800"/><path d="M12 16.800v.1"/>'),
  insta: sv('<rect x="4" y="4" width="16" height="16" rx="4.500"/><circle cx="12" cy="12" r="3.500"/><path d="M16.600 7.400v.1"/>'),
  fala: sv('<path d="M4 20l1.300-4A8 8 0 1 1 8 18.700z"/>'),
  copiar: sv('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>')
};
const MESES_L = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const foto = (u, w) => (u || "").replace(/sz=w\d+/, "sz=w" + w);   // pede ao Drive só o tamanho que a tela usa
const mini = (p, w) => p.foto ? `<img src="${foto(p.foto, w)}" alt="" loading="lazy">` : '<span class="sem"></span>';
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const ext = 'target="_blank" rel="noopener"';

/* ---------- que dia é hoje para a 045? ---------- */
function dataPassada(t, hoje){
  const m = (t || "").match(/(\d{1,2})\/(\d{1,2})/); if (!m) return null;
  const d = new Date(hoje.getFullYear(), +m[2]-1, +m[1]);
  return d > hoje ? new Date(hoje.getFullYear()-1, +m[2]-1, +m[1]) : d;
}
function ultimoAlbum(){
  const hoje = agoraBR().date;
  return ALBUNS.map(a => ({ ...a, d: dataPassada(a.data, hoje) })).sort((a,b) => (b.d||0) - (a.d||0))[0] || null;
}
const albumUnico = () => new Set(Object.values(GRUPOS).map(g => g.ultimoAlbum ? g.ultimoAlbum.url : "")).size === 1;
function proximoDia(){
  const n = agoraBR();
  for (let k = 0; k < 60; k++){
    const d = new Date(n.date); d.setDate(d.getDate() + k);
    const ps = pontosDo(d).filter(p => !(k === 0 && n.min >= toMin(p.horario.fim)));
    if (!ps.length) continue;
    const ini = ps.map(p => p.horario.inicio).sort()[0], fim = ps.map(p => p.horario.fim).sort().pop();
    return { d, ps, ini, fim, k, feriado: feriadoEm(d), vivo: k === 0 && n.min >= toMin(ini) };
  }
  return null;
}
function proximoCancelado(px){   // só interessa o cancelamento da semana e antes do próximo dia de fotos
  const n = agoraBR();
  for (let k = 0; k < 7 && (!px || k < px.k); k++){
    const d = new Date(n.date); d.setDate(d.getDate() + k);
    const c = canceladoEm(d);
    if (c) return { ...c, k };
  }
  return null;
}
const quandoCx = c => c.k === 0 ? "hoje" : c.k === 1 ? "amanhã" : DIAS[c.d.getDay()];
const motivoCx = c => c.recado || (c.chuva ? `Por causa da chuva, a equipe não vai para a estrada ${c.k > 1 ? "nesse dia" : quandoCx(c)}.` : c.recesso ? "A equipe está em recesso." : `A equipe não vai para a estrada ${c.k > 1 ? "nesse dia" : quandoCx(c)}.`);
function situacao(){
  const n = agoraBR(), px = proximoDia(), al = ultimoAlbum();
  const idade = al && al.d ? Math.round((n.date - al.d) / 864e5) : 99;
  const cx = proximoCancelado(px);
  if (cx && cx.k === 0 && idade > 0) return { modo: "cancelado", px, al, cx };
  const jaTeveHoje = pontosDo(n.date).some(p => n.min >= toMin(p.horario.fim));
  if (px && px.vivo) return { modo: "vivo", px, al };
  if (jaTeveHoje && idade > 0) return { modo: "acaminho", px, al };
  if (idade > 0 && cx && cx.k <= 1) return { modo: "cancelado", px, al, cx };
  if (idade > 0 && px && px.k <= 1) return { modo: "proximo", px, al };   // véspera ou manhã de um dia de fotos vale mais que o álbum
  if (al && idade <= 3) return { modo: "album", px, al };
  if (cx) return { modo: "cancelado", px, al, cx };
  return { modo: px ? "proximo" : "album", px, al, antigo: idade > 6 };
}
const emPontos = px => px.ps.length === 1 ? "em 1 ponto" : `em ${px.ps.length} pontos`;
const nomeDia = px => px.k === 0 ? "Hoje" : px.k === 1 ? "Amanhã" : cap(DIAS[px.d.getDay()]);

/* ---------- início ---------- */
function linhaPontos(ps){
  return `<ul class="pontos">${ps.map(p => `<li><button type="button" data-ponto="${p.id}"><span class="ft">${mini(p, 400)}<i class="num">${p.n}</i></span><span><b>${p.nome}</b><span class="hr">${hora(p.horario.inicio)} às ${hora(p.horario.fim)}</span></span>${ic.seta}</button></li>`).join("")}</ul>`;
}
function desenharInicio(){
  const { modo, px, al, antigo, cx } = situacao();
  const btAlbum = (c, t) => al ? `<a class="bt ${c}" href="${al.url}" ${ext}>${ic.camera}${t || `Ver fotos de ${al.data}`}</a>` : `<a class="bt ${c}" href="${CONFIG.site}" ${ext}>${ic.camera}Ver minhas fotos</a>`;
  const btMapa = (c, t) => `<a class="bt ${c}" href="#mapa" data-ir="mapa">${ic.mapa}${t}</a>`;
  const T = {
    vivo:     () => [`Estamos ${CONFIG.regiao} agora`, `Até ${hora(px.fim)}, ${emPontos(px)}. Passe por um deles e depois ache suas fotos aqui.`, btMapa("ciano", "Ver os pontos") + btAlbum("vidro")],
    acaminho: () => ["As fotos de hoje estão a caminho", "Assim que o álbum entrar no site, o botão aparece aqui.", btAlbum("ciano") + btMapa("vidro", "Ver os pontos")],
    album:    () => [al && al.d && !antigo ? `As fotos de ${DIAS[al.d.getDay()]} já estão no site` : "Ache suas fotos", `Ache as suas com uma selfie ou pela placa da moto.${al && al.chamada ? " " + al.chamada : ""}`, btAlbum("ciano") + (px ? btMapa("vidro", "Onde vamos estar") : "")],
    cancelado:() => [`${cap(quandoCx(cx))} não tem foto`, `${motivoCx(cx)}${px ? ` Voltamos ${DIAS[px.d.getDay()]}, ${ddmm(px.d)}, das ${hora(px.ini)} às ${hora(px.fim)}.` : ""}`, btAlbum("ciano") + (px ? btMapa("vidro", "Ver os pontos") : "")],
    proximo:  () => [`${nomeDia(px)} tem foto ${CONFIG.regiao}`, `${ddmm(px.d)}${px.feriado ? ` (${px.feriado})` : ""}, das ${hora(px.ini)} às ${hora(px.fim)}, ${emPontos(px)}. Passe por lá e depois ache suas fotos aqui.`, btMapa("ciano", "Ver onde vamos estar") + btAlbum("vidro")]
  };
  const [h, t, b] = T[modo]();
  const chuva = modo === "cancelado" && cx.chuva;
  document.querySelector(".capa").classList.toggle("chuva", chuva);
  $("#capa").innerHTML = `${chuva ? `<span class="vivo sem">${ic.nuvem}Cancelado pela chuva</span>` : ""}${modo === "vivo" ? '<span class="vivo">Fotografando agora</span>' : ""}<h1>${h}</h1><p>${t}</p><div class="acoes">${b}</div>`;
  $("#ini-pontos").innerHTML = px ? `<div class="cartao"><div class="cab"><div><h2>${cap(DIAS[px.d.getDay()])}, ${ddmm(px.d)}</h2><p>${hora(px.ini)} às ${hora(px.fim)} · ${px.ps.length} ponto${px.ps.length > 1 ? "s" : ""}${px.feriado ? ` · ${px.feriado}` : ""}</p></div>${btMapa("", "Mapa")}</div>${linhaPontos(px.ps)}</div>` : "";
  $("#ini-album").innerHTML = al && modo !== "album" ? faixaAlbum(al) : "";
  desenharIniEvento();
}
function desenharIniEvento(){
  const ev = eventosJuntos();
  $("#ini-evento").innerHTML = ev.length ? `<div class="cab"><h2>Próximo evento</h2><a class="bt" href="#eventos" data-ir="eventos">Ver todos</a></div>${cartaoEvento(ev[0])}` : "";
}
const faixaAlbum = al => `<div class="album"><div><h2>Passou com a gente em ${al.data}?</h2><p>${al.chamada || "Ache suas fotos por selfie ou pela placa da moto."}</p></div><a class="bt ciano" href="${al.url}" ${ext}>${ic.camera}Ver fotos de ${al.data}</a></div>`;

/* ---------- eventos: os dias do mesmo evento viram um cartão só ---------- */
function eventosJuntos(){
  const out = [];
  for (const e of EVENTOS){
    const nome = e.nome.replace(/\s*\(\d+º dia\)\s*$/i, ""), a = out.find(x => x.nome === nome && x.local === e.local);
    if (a) a.dias.push(e); else out.push({ ...e, nome, dias: [e] });
  }
  return out;
}
function dataEvento(e){
  const ds = e.dias.map(x => x.data), a = ds[0], z = ds[ds.length-1];
  if (ds.length === 1) return `${cap(DIAS[a.getDay()])}, ${a.getDate()} de ${MESES_L[a.getMonth()]}`;
  return a.getMonth() === z.getMonth() ? `${ds.map(d => d.getDate()).join(" e ")} de ${MESES_L[a.getMonth()]}` : `${ddmm(a)} a ${ddmm(z)}`;
}
function cartaoEvento(e, semData){
  const onde = [e.local, e.cidade].filter(Boolean).join(", ");
  const hs = e.dias.filter(x => x.ini).map(x => (e.dias.length > 1 ? cap(DIAS[x.data.getDay()]) + ", " : "") + faixa(x.ini, x.fim)).join(" · ");
  return `<article class="cartao ev">${e.img ? `<img class="poster" src="${foto(e.img, 500)}" alt="Cartaz: ${e.nome}" loading="lazy">` : '<span class="poster"></span>'}
    <div>${semData === true ? "" : `<span class="data">${dataEvento(e)}</span>`}<h3>${e.nome}</h3>${onde ? `<p class="menor">${onde}</p>` : ""}${hs ? `<p class="menor">${hs}</p>` : ""}</div>
    <div class="acoes">${e.link ? `<a class="bt navy" href="${e.link}" ${ext}>Ver evento</a>` : ""}${onde ? `<a class="bt" href="${mapsBusca(onde)}" ${ext}>${ic.rota}Como chegar</a>` : ""}</div></article>`;
}
function desenharEventos(){
  const ev = eventosJuntos();
  $("#eventos").innerHTML = ev.map(e => cartaoEvento(e)).join("") + `<div class="cartao vazio"><h3>Vai ter evento na sua cidade?</h3>A cobertura não tem custo para o organizador.<br><a class="bt verde" href="${waLink("Olá! Quero falar sobre a cobertura de um evento.")}" ${ext}>Chamar no WhatsApp</a></div>`;
}

/* ---------- agenda ---------- */
function desenharAgenda(){
  const n = agoraBR(), blocos = [];
  const ate = n.wd === 0 ? 7 : 7 - n.wd, quando = (d, k) => [k === 0 ? "hoje" : k === 1 ? "amanhã" : "", feriadoEm(d)].filter(Boolean).join(" · ");
  for (let k = 0; k <= 45; k++){
    const d = new Date(n.date); d.setDate(d.getDate() + k);
    const cx = canceladoEm(d);
    if (k > ate){   // depois de domingo, só os dias extras marcados no calendário, em resumo
      const ex = regraDo(d) && !costumeiros(d).length ? pontosDo(d) : [];
      if (ex.length) blocos.push({ d, h: `<div class="cartao extra"><p>${hora(ex.map(p => p.horario.inicio).sort()[0])} às ${hora(ex.map(p => p.horario.fim).sort().pop())} · ${ex.length} ponto${ex.length > 1 ? "s" : ""}</p><a class="bt" href="#mapa" data-ir="mapa">${ic.mapa}Mapa</a></div>`, t: `${cap(DIAS[d.getDay()])}, ${ddmm(d)}`, s: quando(d, k) });
      continue;
    }
    if (cx){ blocos.push({ d, h: `<div class="cartao sem-foto">${cx.chuva ? ic.nuvem : ""}<div><h3>Não vamos fotografar</h3><p>${motivoCx({ ...cx, k })}</p></div></div>`, t: `${cap(DIAS[d.getDay()])}, ${ddmm(d)}`, s: quando(d, k) }); continue; }
    const ps = pontosDo(d).filter(p => !(k === 0 && n.min >= toMin(p.horario.fim)));
    if (ps.length) blocos.push({ d, h: `<div class="cartao">${linhaPontos(ps)}</div>`, t: `${cap(DIAS[d.getDay()])}, ${ddmm(d)}`, s: quando(d, k) });
  }
  for (const e of eventosJuntos()) blocos.push({ d: e.data, h: cartaoEvento(e, true), t: dataEvento(e), s: "evento" });
  $("#agenda").innerHTML = blocos.sort((a,b) => a.d - b.d).map(b => `<div class="dia"><h2>${b.t}${b.s ? ` <small>${b.s}</small>` : ""}</h2>${b.h}</div>`).join("") || '<div class="cartao vazio">Nada marcado por enquanto.</div>';
}

/* ---------- mapa: só carrega quando a pessoa abre ---------- */
let mapa = null, leafletP = null; const marcas = {};
function carregarLeaflet(){
  if (window.L) return Promise.resolve();
  if (!leafletP) leafletP = new Promise((ok, erro) => {
    const base = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet";
    const c = document.createElement("link"); c.rel = "stylesheet"; c.href = base + ".css"; c.integrity = "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H"; c.crossOrigin = "anonymous";
    const s = document.createElement("script"); s.src = base + ".js"; s.integrity = "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH"; s.crossOrigin = "anonymous";
    s.onload = ok; s.onerror = erro; document.head.append(c, s);
  });
  return leafletP;
}
function separarPinos(){   // dois pontos muito perto: um pino inclina para cada lado
  const el = p => document.querySelector(`.pino[data-p="${p.id}"]`), px = PONTOS.map(p => ({ p, c: mapa.latLngToContainerPoint([p.lat, p.lng]) }));
  px.forEach(a => el(a.p) && el(a.p).classList.remove("esq", "dir"));
  px.forEach((a, i) => px.slice(i+1).forEach(b => {
    if (Math.hypot(a.c.x - b.c.x, a.c.y - b.c.y) > 34) return;
    const [e, d] = a.c.x <= b.c.x ? [a, b] : [b, a];
    if (el(e.p)) el(e.p).classList.add("esq"); if (el(d.p)) el(d.p).classList.add("dir");
  }));
}
async function abrirMapa(){
  await Promise.all([prontos, carregarLeaflet()]);
  if (!mapa){
    mapa = L.map("map", { scrollWheelZoom: false, zoomSnap: .5 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mapa);
    mapa.setView([-25.27, -54.03], 10);
    PONTOS.forEach(p => {
      marcas[p.id] = L.marker([p.lat, p.lng], { title: p.nome, alt: p.nome, icon: L.divIcon({ className: "", iconSize: [34, 42], iconAnchor: [17, 42], popupAnchor: [0, -38], html: `<div class="pino" data-p="${p.id}"><i></i><b>${p.n}</b></div>` }) })
        .bindPopup(`<b>${p.nome}</b>${textoHorario(p)}<br><a href="${rota(p)}" ${ext}>Como chegar</a>`).addTo(mapa).on("popupopen", () => marcar(p.id, true));
    });
    mapa.on("zoomend", separarPinos);
  }
  mapa.invalidateSize();
  if (PONTOS.length && !mapa._visto){ mapa._visto = true; mapa.fitBounds(L.latLngBounds(PONTOS.map(p => [p.lat, p.lng])), { paddingTopLeft: [34, 58], paddingBottomRight: [34, 22], maxZoom: 14, animate: false }); }
  separarPinos();
}
function marcar(id){
  document.querySelectorAll(".pt.ativo,.pino.ativo").forEach(e => e.classList.remove("ativo"));
  const c = document.getElementById("pt-" + id), p = document.querySelector(`.pino[data-p="${id}"]`);
  if (c) c.classList.add("ativo"); if (p) p.classList.add("ativo");
}
async function abrirPonto(id){
  if (!PONTOS.some(p => p.id === id)) return;
  if (abaAtual !== "mapa"){ location.hash = "mapa"; mostrar("mapa"); }
  await abrirMapa();
  const p = PONTOS.find(x => x.id === id);
  mapa.setView([p.lat, p.lng], 14, { animate: false }); marcas[id].openPopup(); marcar(id); scrollTo(0, 0);
}
function desenharLista(){
  const px = proximoDia(), al = ultimoAlbum(), um = albumUnico();
  $("#mapa-sub").textContent = px ? `Próxima vez: ${DIAS[px.d.getDay()]}, ${ddmm(px.d)}, das ${hora(px.ini)} às ${hora(px.fim)}` : "";
  $("#mapa-album").innerHTML = "";
  $("#lista").innerHTML = PONTOS.map(p => {
    const a = albumDe(p);
    return `<article class="cartao pt" id="pt-${p.id}"><div class="t"><span class="ft">${mini(p, 400)}<i class="num">${p.n}</i></span><div><h3>${p.nome}</h3><span class="h">${textoHorario(p)}</span><p>${p.descricao}</p></div></div>
      <div class="acoes"><a class="bt navy" href="${rota(p)}" ${ext}>${ic.rota}Como chegar</a><a class="bt" href="${waze(p)}" ${ext}>Waze</a><button type="button" class="bt so" data-share="${p.id}" aria-label="Compartilhar ${p.nome}">${ic.partilha}</button></div>
      ${a && !um ? `<div class="acoes"><a class="bt" href="${a.url}" ${ext}>${ic.camera}Ver fotos de ${a.data}</a></div>` : ""}</article>`;
  }).join("") + (al && um ? faixaAlbum(al) : "") || `<div class="cartao vazio">${falhou ? "Os pontos não carregaram agora. Atualize a página" : "Nenhum ponto ativo no momento. Chame no WhatsApp para saber onde estaremos"}.</div>`;
}

/* ---------- equipe e ajuda ---------- */
function desenharEquipe(){
  const rosto = m => m.foto ? `<img class="rosto" src="${foto(m.foto, 320)}" alt="${m.nome}" loading="lazy">` : `<span class="rosto">${m.nome.split(/\s+/).map(x => x[0]).slice(0,2).join("")}</span>`;
  const ig = m => m.ig ? `<a class="arroba" href="${m.ig.url}" ${ext}>@${m.ig.user}</a>` : "";
  const com = EQUIPE.filter(m => m.sobre), sem = EQUIPE.filter(m => !m.sobre);
  if (!EQUIPE.length){ $("#equipe").innerHTML = '<div class="cartao vazio">A equipe não carregou agora. Atualize a página.</div>'; return; }
  $("#equipe").innerHTML = `<div class="lideres">${com.map(m => `<article class="cartao lider">${rosto(m)}<div><h3>${m.nome}</h3><span class="papel">${m.funcao}</span><p class="menor">${m.sobre}</p>${ig(m)}</div></article>`).join("")}</div>
    <div class="time">${sem.map(m => `<article class="cartao gente">${rosto(m)}<h3>${m.nome}</h3><span class="papel">${m.funcao}</span>${ig(m)}</article>`).join("")}</div>`;
}
function desenharAjuda(){
  const ps = AJUDA.filter(a => a.tipo.startsWith("passo")), pg = AJUDA.filter(a => a.tipo.startsWith("pergunta")), al = ultimoAlbum();
  $("#ajuda").innerHTML = `<div class="cab"><div><h1 class="t2">Como comprar suas fotos</h1><p>Do álbum ao download, passo a passo.</p></div></div>
    <div class="acoes" style="margin-bottom:16px">${al ? `<a class="bt ciano" href="${al.url}" ${ext}>${ic.camera}Ver fotos de ${al.data}</a>` : ""}<a class="bt" href="${CONFIG.site}" ${ext}>Outros álbuns</a></div>
    <ol class="passos">${ps.map(a => `<li><div><h3>${a.titulo}</h3><p>${a.texto}</p></div></li>`).join("")}</ol>
    <h2 style="margin:26px 0 4px">Dúvidas frequentes</h2>${pg.map(a => `<details><summary>${a.titulo}</summary><p>${a.texto}</p></details>`).join("")}
    <div class="acoes" style="margin-top:16px"><a class="bt verde" href="${waLink("Olá! Preciso de ajuda para comprar minhas fotos.")}" ${ext}>${ic.fala}Pedir ajuda no WhatsApp</a></div>`;
}

/* ---------- portfólio ---------- */
let filtroPf = "", pfTodos = false;
function desenharPortfolio(){
  const ev = PORTFOLIO, ordem = ["off","moto","carro","pista"], pos = c => { const i = ordem.findIndex(o => semAcento(c).startsWith(o)); return i < 0 ? 9 : i; };
  const cats = [...new Set(ev.map(e => e.cat).filter(Boolean))].sort((a,b) => pos(a) - pos(b));
  const cid = {}; ev.forEach(e => { if (e.cidade) cid[e.cidade] = (cid[e.cidade]||0) + 1; });
  const cs = Object.entries(cid).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
  const desde = ev.length ? Math.min(...ev.map(e => e.data.getFullYear())) : 2025;
  const lista = ev.filter(e => !filtroPf || e.cat === filtroPf), ver = pfTodos ? lista : lista.slice(0, 8);
  const im = f => `img/portfolio/${f}.webp`, dt = d => `${ddmm(d)}/${String(d.getFullYear()).slice(2)}`;
  const cta = `<div class="acoes"><a class="bt verde" href="${waLink("Olá! Vi o portfólio da 045NAFOTO e quero falar sobre a cobertura de um evento.")}" ${ext}>${ic.fala}Quero cobertura no meu evento</a></div>`;
  $("#portfolio").innerHTML = `<div class="bloco"><div class="cab"><div><h1 class="t2">Portfólio de eventos</h1></div></div>
      <div class="nums"><div><b>${ev.length}</b><span>eventos</span></div><div><b>${cs.length}</b><span>cidades</span></div><div><b>${EQUIPE.length || "—"}</b><span>fotógrafos</span></div><div><b>${desde}</b><span>início</span></div></div>
      <p class="txt" style="margin:16px 0">No dia do evento a equipe se espalha: largada, trilha, obstáculos, chegada, pódio e público ficam cobertos ao mesmo tempo. As fotos vão à venda no site no mesmo dia.</p>${cta}</div>
    <div class="bloco"><div class="cab"><h2>Fotos que o público quer guardar</h2></div><div class="gal">${[5,1,4,3,6,8,2,7].map(n => `<img src="${im("foto-"+n)}" alt="Foto de evento coberto pela 045NAFOTO" loading="lazy">`).join("")}</div></div>
    <div class="bloco"><div class="cab"><div><h2>Três passeios dentro da Itaipu</h2><p>Credenciamento, horários rígidos e muitas motos ao mesmo tempo.</p></div></div>
      <div class="itaipu"><div class="mk"><div class="cartao"><h3>7º Itaipu Ride</h3><p>12/04/2025 · Felinas da Fronteira</p></div><div class="cartao"><h3>Itaipu Ride 2026</h3><p>11/04/2026 · Felinas da Fronteira</p></div><div class="cartao"><h3>1º Passeio Motociclístico da ROCAM</h3><p>10/10/2026 · 14º BPM</p></div></div>
      <img src="${im("itaipu1")}" alt="Motociclistas na barreira de controle da Itaipu" loading="lazy"><img src="${im("itaipu2")}" alt="Casal de motociclistas no Itaipu Ride" loading="lazy"></div></div>
    <div class="bloco"><div class="cab"><div><h2>Os eventos anunciam a 045</h2><p>Nossa presença sai no cartaz oficial.</p></div></div>
      <div class="fila">${[["cartaz1","Indomáveis Motors · Cascavel"],["cartaz2","Frates Libertatis MC · Foz"],["cartaz3","1º Passeio da ROCAM"],["cartaz4","4ª Feijoada dos Dragões da Alvorada"]].map(([f,t]) => `<figure><img src="${im(f)}" alt="Cartaz ${t}" loading="lazy"><figcaption>${t}</figcaption></figure>`).join("")}</div></div>
    <div class="bloco"><div class="cab"><h2>Eventos cobertos</h2></div>
      <div class="chips"><button type="button" data-pf="" aria-pressed="${!filtroPf}">Todos · ${ev.length}</button>${cats.map(c => `<button type="button" data-pf="${c}" aria-pressed="${filtroPf === c}">${c} · ${ev.filter(e => e.cat === c).length}</button>`).join("")}</div>
      <div class="cartao linhas duas-col">${ver.map(e => `<div><time>${dt(e.data)}</time><div><h3>${e.nome}</h3><p>${[e.org, e.cidade].filter(Boolean).join(" · ")}</p></div></div>`).join("")}</div>
      ${lista.length > 8 && !pfTodos ? `<button type="button" class="bt largo" style="margin-top:10px" id="pf-todos">Ver todos os ${lista.length} eventos</button>` : ""}
      <h3 style="margin:20px 0 10px">Onde já fomos</h3><div class="cids">${cs.map(([c,n]) => `<span>${c}<b>${n}</b></span>`).join("")}</div></div>
    <div class="bloco"><div class="cab"><h2>Como funciona a cobertura</h2></div><div class="org">${[["Você conta o evento","Tipo, data, local, percurso e tamanho do público."],["Montamos a equipe","Definimos quantos fotógrafos e onde cada um fica."],["Fotos no mesmo dia","O participante acha as fotos dele com uma selfie."]].map(([a,b]) => `<div class="cartao"><h3>${a}</h3><p>${b}</p></div>`).join("")}</div><div style="margin-top:14px">${cta}</div></div>`;
}

/* ---------- navegação: o botão voltar do celular volta para a aba anterior ---------- */
const ABAS = { inicio: "", mapa: "Mapa dos pontos", agenda: "Agenda 045", eventos: "Próximos eventos", portfolio: "Portfólio de eventos", equipe: "Nossa equipe", ajuda: "Como comprar" };
const TITULO = document.title; let abaAtual = null;
function mostrar(nome){
  if (!Object.prototype.hasOwnProperty.call(ABAS, nome)) nome = "inicio";
  if (nome === abaAtual) return;
  if (abaAtual) medir("abrir_aba", { aba: nome });           // conta só troca de aba de verdade, não a abertura da página
  abaAtual = nome;
  document.querySelectorAll(".aba").forEach(s => s.hidden = s.id !== "aba-" + nome);
  document.querySelectorAll("[data-ir]").forEach(a => a.closest(".menu,.barra") && (a.dataset.ir === nome ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.title = ABAS[nome] ? `${ABAS[nome]} · 045NAFOTO` : TITULO;
  scrollTo({ top: 0, behavior: "instant" });
  if (nome === "mapa") abrirMapa().catch(() => { $("#map").innerHTML = '<p class="vazio">O mapa não abriu. Use o botão Como chegar de cada ponto.</p>'; });
}
window.addEventListener("hashchange", () => mostrar(location.hash.slice(1) || "inicio"));

/* ---------- folha de opções ---------- */
let focoAntes = null;
function abrirFolha(titulo, ops){
  $("#folha-t").textContent = titulo;
  $("#folha-op").innerHTML = ops.map(o => o.id ? `<button type="button" class="op" id="${o.id}">${o.i}${o.t}</button>` : `<a class="op" href="${o.h}" ${o.h.startsWith("#") ? "" : ext}>${o.i}${o.t}</a>`).join("") + '<button type="button" class="op" id="folha-x" style="justify-content:center;color:var(--cinza)">Fechar</button>';
  focoAntes = document.activeElement; $("#folha").classList.add("aberta"); $("#folha-op").querySelector(".op").focus();
}
function fecharFolha(){ $("#folha").classList.remove("aberta"); if (focoAntes) focoAntes.focus(); }
const avisar = t => { const a = $("#aviso"); a.textContent = t; a.classList.add("ver"); setTimeout(() => a.classList.remove("ver"), 2200); };
$("#abrir-mais").onclick = () => abrirFolha("Mais", [
  { h: "#eventos", i: ic.agenda, t: "Próximos eventos" }, { h: "#portfolio", i: ic.album, t: "Portfólio de eventos" }, { h: "#equipe", i: ic.equipe, t: "Nossa equipe" },
  { h: "#ajuda", i: ic.ajuda, t: "Como comprar" }, { h: "https://instagram.com/045nafoto", i: ic.insta, t: "Instagram @045nafoto" }, { h: waLink(CONFIG.mensagemWhats), i: ic.fala, t: "WhatsApp" }]);
$("#folha").addEventListener("click", e => { if (e.target.id === "folha" || e.target.closest(".op")) fecharFolha(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") fecharFolha(); });

document.addEventListener("click", async e => {
  const p = e.target.closest("[data-ponto]"); if (p) return abrirPonto(p.dataset.ponto);
  const f = e.target.closest("[data-pf]"); if (f){ filtroPf = f.dataset.pf; pfTodos = false; return desenharPortfolio(); }
  if (e.target.closest("#pf-todos")){ pfTodos = true; return desenharPortfolio(); }
  const s = e.target.closest("[data-share]"); if (!s) return;
  const pt = PONTOS.find(x => x.id === s.dataset.share), url = linkPonto(pt);
  const texto = `${pt.nome}: a 045NAFOTO fotografa aqui (${textoHorario(pt).toLowerCase()}).\nLocalização: https://maps.google.com/?q=${pt.lat},${pt.lng}\nMapa completo: ${url}`;
  medir("compartilhar_ponto", { ponto: pt.id });
  if (navigator.share && matchMedia("(pointer:coarse)").matches){ try { await navigator.share({ title: pt.nome, text: texto, url }); } catch (_) {} return; }
  abrirFolha("Compartilhar " + pt.nome, [{ h: "https://wa.me/?text=" + encodeURIComponent(texto), i: ic.fala, t: "Enviar pelo WhatsApp" }, { id: "copiar", i: ic.copiar, t: "Copiar o link" }]);
  $("#copiar").onclick = () => navigator.clipboard.writeText(url).then(() => avisar("Link copiado"), () => avisar("Não consegui copiar"));
});

/* ---------- estatística: cada botão com o próprio nome ---------- */
if (/^\d{10,20}$/.test(CONFIG.metaPixel)){
  const f = window.fbq = function(){ f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
  window._fbq = f; f.push = f; f.loaded = true; f.version = "2.0"; f.queue = [];
  const s = document.createElement("script");
  s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(s);
  fbq("init", CONFIG.metaPixel);
  fbq("track", "PageView");
}
if (/^G-[A-Z0-9]+$/.test(CONFIG.analytics)){
  window.dataLayer = window.dataLayer || [];
  window.gtag = function(){ dataLayer.push(arguments); };
  gtag("js", new Date());
  gtag("config", CONFIG.analytics);
  const s = document.createElement("script");
  s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + CONFIG.analytics;
  document.head.appendChild(s);
}
function medir(evento, dados){
  if (window.gtag) gtag("event", evento, dados || {});
  if (window.fbq) evento === "clique_whatsapp" ? fbq("track", "Contact") : fbq("trackCustom", evento, dados || {});
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]"); if (!a || a.getAttribute("href").startsWith("#")) return;
  const h = a.href, nome = /wa\.me\//.test(h) ? "clique_whatsapp" : /instagram\.com/.test(h) ? "clique_instagram" : /\/album\//.test(h) ? "ver_album" : /045nafoto\.com\.br|banlek\.com/.test(h) ? "abrir_loja" : /google\.com\/maps|waze\.com/.test(h) ? "como_chegar" : "clique_link";
  medir(nome, { aba: abaAtual, link: h.slice(0, 100) });
}, true);

/* ---------- foto do Drive recusada por excesso de acessos: tenta de novo, no máximo duas vezes ---------- */
document.addEventListener("error", e => {
  const i = e.target, n = i.tagName === "IMG" && /^https:\/\/drive\.google\.com\//.test(i.src) ? +(i.dataset.vez || 0) : 9;
  if (n >= 2) return;
  i.dataset.vez = n + 1;
  setTimeout(() => { i.src = i.src.replace(/&vez=\d$/, "") + "&vez=" + (n + 1); }, 1200 * (n + 1) + Math.random() * 600);
}, true);

/* ---------- começo ---------- */
document.querySelectorAll("[data-loja]").forEach(a => { a.href = CONFIG.site; a.target = "_blank"; a.rel = "noopener"; });
document.querySelectorAll("[data-wa]").forEach(a => { a.href = waLink(a.dataset.wa || CONFIG.mensagemWhats); a.target = "_blank"; a.rel = "noopener"; });
$("#ano").textContent = agoraBR().date.getFullYear();
const prontos = Promise.all([carregarPontos().catch(() => { falhou = true; }), carregarCalendario()]).then(() => {   // os pontos e o álbum aparecem sem esperar o resto
  PONTOS.forEach((p, k) => p.n = k + 1);
  desenharInicio(); desenharLista(); desenharAgenda();
});
const dados = Promise.all([prontos, carregarExtras()]).then(() => {
  desenharIniEvento(); desenharAgenda(); desenharEventos(); desenharPortfolio(); desenharEquipe(); desenharAjuda();
});
mostrar(location.hash.slice(1) || "inicio");
const pedido = new URLSearchParams(location.search).get("ponto");
if (pedido) prontos.then(() => abrirPonto(pedido));

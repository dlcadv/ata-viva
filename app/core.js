/* Ata Viva — copiloto de reunião. Tudo fica salvo neste aparelho (IndexedDB). */
{
const PLAT = document.documentElement.dataset.plat || 'windows';
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const fmt = ms => { const s = Math.floor(ms / 1000); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const brDate = iso => iso ? iso.split('-').reverse().join('/') : '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const toast = msg => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); };

/* ---------- Modelos ---------- */
const KINDS = [
  {k:'decisao', l:'Decisão', c:'#1d2bd8'},
  {k:'tarefa', l:'Tarefa', c:'#16794a'},
  {k:'prazo', l:'Prazo', c:'#8a3ffc'},
  {k:'risco', l:'Risco', c:'#d7263d'},
  {k:'duvida', l:'Dúvida', c:'#b35c00'},
  {k:'importante', l:'Importante', c:'#0d7680'}
];
const KL = Object.fromEntries(KINDS.map(x => [x.k, x]));
const TEMPLATES = {
  cliente: {
    l: 'Reunião com cliente',
    extra: [['cliente','Cliente'],['assunto','Assunto / nº do processo']],
    agenda: [['Abertura, objetivo e aviso de gravação',5],['Relato dos fatos pelo cliente',20],['Documentos e provas disponíveis',10],['Orientação jurídica, riscos e alternativas',15],['Honorários, próximos passos e prazos',10]],
    sections: [['resumo','Resumo da reunião'],['fatos','Fatos relatados pelo cliente'],['orientacao','Orientação jurídica dada'],['decisoes','Decisões'],['tarefas','Tarefas (o quê — responsável — prazo)'],['documentos','Documentos solicitados ao cliente'],['riscos','Riscos e pontos de atenção'],['pendencias','Dúvidas e pendências'],['honorarios','Honorários / condições combinadas']]
  },
  interna: {
    l: 'Reunião interna',
    extra: [['area','Equipe / área']],
    agenda: [['Abertura e pauta',5],['Andamento dos casos e projetos',20],['Decisões necessárias',15],['Distribuição de tarefas',10],['Encerramento',5]],
    sections: [['resumo','Resumo da reunião'],['decisoes','Decisões'],['tarefas','Tarefas (o quê — responsável — prazo)'],['riscos','Riscos e pontos de atenção'],['pendencias','Dúvidas e pendências'],['proximos','Próxima reunião / encaminhamentos']]
  }
};
const MARK_TO_SECTION = {decisao:'decisoes', tarefa:'tarefas', prazo:'tarefas', risco:'riscos', duvida:'pendencias', importante:'resumo'};

/* ---------- Banco local (IndexedDB) ---------- */
let dbp;
const db = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('ata-viva', 1);
  r.onupgradeneeded = () => {
    const d = r.result;
    d.createObjectStore('meetings', {keyPath: 'id'});
    d.createObjectStore('chunks', {autoIncrement: true}).createIndex('mid', 'mid');
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (store, mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const out = fn(t.objectStore(store)); t.oncomplete = () => res(out && 'result' in out ? out.result : out); t.onerror = () => rej(t.error); }); };
const put = (store, v) => tx(store, 'readwrite', s => s.put(v));
const getAll = store => tx(store, 'readonly', s => s.getAll());
const getOne = (store, k) => tx(store, 'readonly', s => s.get(k));
const chunksOf = mid => tx('chunks', 'readonly', s => s.index('mid').getAll(mid));
const delMeeting = async mid => {
  await tx('meetings', 'readwrite', s => s.delete(mid));
  const d = await db();
  await new Promise(res => { const t = d.transaction('chunks', 'readwrite'); const c = t.objectStore('chunks').index('mid').openCursor(IDBKeyRange.only(mid)); c.onsuccess = () => { const cur = c.result; if (cur) { cur.delete(); cur.continue(); } }; t.oncomplete = res; });
};
navigator.storage?.persist?.();

/* ---------- Estado ---------- */
let M = null;        // reunião aberta
let L = null;        // sessão ao vivo
let saveTimer = 0;
const save = (now) => { if (!M) return; clearTimeout(saveTimer); const m = M; const go = () => put('meetings', JSON.parse(JSON.stringify(m))).catch(e => toast('Erro ao salvar: ' + e.message)); now ? go() : (saveTimer = setTimeout(go, 1500)); };

/* ---------- Telas ---------- */
const top = (title, back) => `<header class="top"><div class="wrap">${back ? `<button id="back" aria-label="Voltar">←</button>` : ''}<b class="grow">${esc(title)}</b><span class="small">${PLAT === 'ipad' ? 'iPad' : 'Windows'}</span></div></header>`;

async function home() {
  stopLive();
  M = null;
  const all = (await getAll('meetings')).sort((a, b) => (b.created || 0) - (a.created || 0));
  app.innerHTML = top('Ata Viva') + `<main class="wrap">
  <section class="hero"><h1>Grave, marque e saia da reunião com a ata pronta.</h1>
  <p class="mute">Áudio integral, transcrição com horário e marcadores de um toque. Tudo fica guardado só neste aparelho.</p>
  <div class="row"><button class="pri" data-new="cliente">+ Reunião com cliente</button><button class="pri" data-new="interna">+ Reunião interna</button></div></section>
  <h2>Reuniões</h2>
  ${all.length ? `<div class="list">${all.map(m => `<div class="item"><div class="grow"><div class="row"><span class="tag ${m.type}">${m.type === 'cliente' ? 'Cliente' : 'Interna'}</span>${m.status === 'gravando' ? '<span class="tag alerta">Interrompida — áudio salvo</span>' : ''}</div><b>${esc(m.title || 'Sem título')}</b><div class="small mute">${brDate(m.date)} · ${fmt(m.duration || 0)} · ${(m.marks || []).length} marcações</div></div><button data-open="${esc(m.id)}">Abrir</button></div>`).join('')}</div>` : '<p class="mute">Nenhuma reunião ainda.</p>'}
  <h2>Cópia de segurança</h2>
  <p class="small mute">Exporta textos, marcações e atas (sem áudio) num arquivo .json. Use de vez em quando, porque limpar os dados do navegador apaga as reuniões.</p>
  <div class="row"><button id="bk">Exportar backup</button><label class="btn" style="margin:0">Importar backup<input type="file" id="imp" accept=".json" hidden></label></div>
  </main>`;
  app.querySelectorAll('[data-new]').forEach(b => b.onclick = () => setup(newMeeting(b.dataset.new)));
  app.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { M = await getOne('meetings', b.dataset.open); M.status === 'setup' ? setup(M) : review(); });
  $('#bk').onclick = async () => download(new Blob([JSON.stringify(await getAll('meetings'), null, 1)], {type: 'application/json'}), `ata-viva-backup-${today()}.json`);
  $('#imp').onchange = async e => { try { const arr = JSON.parse(await e.target.files[0].text()); for (const m of arr) if (m.id) await put('meetings', m); toast(arr.length + ' reuniões importadas'); home(); } catch { toast('Arquivo inválido'); } };
}

function newMeeting(type) {
  const t = TEMPLATES[type];
  return {id: uid(), type, created: Date.now(), status: 'setup', title: '', date: today(), objective: '', participants: '', extra: {},
    agenda: t.agenda.map(([title, min]) => ({title, min})), consent: false, transcript: [], marks: [], notes: '', ata: {}, duration: 0, mime: ''};
}

function setup(m) {
  M = m;
  const t = TEMPLATES[m.type];
  const draw = () => {
    app.innerHTML = top(t.l, true) + `<main class="wrap"><h1>Preparar reunião</h1>
    <div class="grid2"><div>
      <label for="f-title">Título</label><input id="f-title" value="${esc(m.title)}" placeholder="${m.type === 'cliente' ? 'Ex.: Primeira reunião — ação trabalhista' : 'Ex.: Reunião semanal da equipe'}">
      ${t.extra.map(([k, l]) => `<label for="x-${k}">${l}</label><input id="x-${k}" data-x="${k}" value="${esc(m.extra[k])}">`).join('')}
      <label for="f-date">Data</label><input id="f-date" type="date" value="${esc(m.date)}">
      <label for="f-part">Participantes (um por linha)</label><textarea id="f-part">${esc(m.participants)}</textarea>
      <label for="f-obj">Objetivo da reunião</label><textarea id="f-obj" placeholder="O que precisa sair decidido daqui?">${esc(m.objective)}</textarea>
    </div><div>
      <label>Pauta e tempo previsto (min)</label>
      <div id="ag">${m.agenda.map((a, i) => `<div class="agenda-row"><input data-ag="${i}" value="${esc(a.title)}" aria-label="Item ${i + 1}"><input data-min="${i}" type="number" min="1" value="${a.min}" aria-label="Minutos"><button class="ghost" data-del="${i}" aria-label="Remover item">×</button></div>`).join('')}</div>
      <button id="add">+ Item de pauta</button>
      <p class="small mute" style="margin-top:8px">Total previsto: ${m.agenda.reduce((s, a) => s + (+a.min || 0), 0)} min</p>
      <div class="card" style="margin-top:16px"><b>Aviso de gravação (LGPD)</b>
      <p class="small">Leia em voz alta antes de começar: “Esta reunião será gravada e transcrita apenas para registro e elaboração da ata. O arquivo fica sob sigilo profissional e não será compartilhado sem autorização.”</p>
      <label style="display:flex;gap:10px;align-items:center;font-weight:600"><input type="checkbox" id="f-consent" style="width:auto" ${m.consent ? 'checked' : ''}> Os participantes foram avisados e concordaram</label></div>
      <div class="row" style="margin-top:16px"><button class="rec grow" id="go">● Iniciar reunião</button><button id="sv">Salvar para depois</button></div>
    </div></div></main>`;
    const sync = () => {
      m.title = $('#f-title').value; m.date = $('#f-date').value; m.participants = $('#f-part').value; m.objective = $('#f-obj').value; m.consent = $('#f-consent').checked;
      app.querySelectorAll('[data-x]').forEach(i => m.extra[i.dataset.x] = i.value);
      app.querySelectorAll('[data-ag]').forEach(i => m.agenda[i.dataset.ag].title = i.value);
      app.querySelectorAll('[data-min]').forEach(i => m.agenda[i.dataset.min].min = Math.max(1, +i.value || 1));
    };
    app.querySelector('main').addEventListener('input', sync);
    $('#back').onclick = () => { sync(); save(true); home(); };
    $('#add').onclick = () => { sync(); m.agenda.push({title: '', min: 10}); draw(); };
    app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { sync(); m.agenda.splice(+b.dataset.del, 1); draw(); });
    $('#sv').onclick = () => { sync(); save(true); toast('Reunião salva'); home(); };
    $('#go').onclick = () => { sync(); if (!m.consent) return toast('Confirme o aviso de gravação antes de começar'); if (!m.title) m.title = t.l + ' ' + brDate(m.date); live(); };
  };
  draw();
}

/* ---------- Ao vivo ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

async function live() {
  const m = M;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}}); }
  catch { return toast('Sem acesso ao microfone. Libere a permissão nas configurações do navegador.'); }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''].find(t => !t || MediaRecorder.isTypeSupported?.(t));
  const rec = new MediaRecorder(stream, mime ? {mimeType: mime} : undefined);
  m.mime = rec.mimeType || mime || 'audio/webm';
  m.status = 'gravando'; m.started = Date.now(); m.agendaLog = [{i: 0, t: 0}];
  let seq = 0;
  L = {stream, rec, acc: 0, since: performance.now(), paused: false, ag: 0, agT: 0, interim: '', sr: null, srOn: !!SR, wake: null, tick: 0};
  rec.ondataavailable = e => { if (e.data.size) put('chunks', {mid: m.id, seq: seq++, blob: e.data}).catch(() => toast('Falha ao salvar trecho de áudio')); };
  rec.start(4000);
  save(true);
  try { L.wake = await navigator.wakeLock?.request('screen'); } catch {}
  addEventListener('beforeunload', guard);
  drawLive();
  if (L.srOn) startSR();
  L.tick = setInterval(tick, 500);
}
const guard = e => { if (L) { e.preventDefault(); e.returnValue = ''; } };
const elapsed = () => L ? L.acc + (L.paused ? 0 : performance.now() - L.since) : 0;

function startSR() {
  if (!SR || !L) return;
  const r = new SR();
  r.lang = 'pt-BR'; r.continuous = true; r.interimResults = true;
  let segStart = null;
  r.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (segStart === null) segStart = elapsed();
      if (res.isFinal) { const text = res[0].transcript.trim(); if (text) { M.transcript.push({t: Math.max(0, segStart - 1500), text}); save(); } segStart = null; }
      else interim += res[0].transcript;
    }
    L.interim = interim; drawTranscript();
  };
  r.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { L.srOn = false; setSRLabel(); toast('Transcrição ao vivo indisponível aqui. O áudio continua gravando.'); } };
  r.onend = () => { if (L && L.srOn && !L.paused) setTimeout(() => L && L.srOn && !L.paused && startSR(), 250); };
  try { r.start(); L.sr = r; } catch {}
}
function stopSR() { try { L?.sr?.stop(); } catch {} if (L) L.sr = null; }

function drawLive() {
  const m = M;
  app.innerHTML = top(m.title, false) + `<main class="wrap">
  <div class="live"><section>
    <div class="row"><div class="status"><span class="dot on" id="dot"></span><span id="st">Gravando</span></div><span class="grow"></span>
    <button id="sr-t" class="ghost"></button></div>
    <div class="transcript" id="tr" aria-live="polite"></div>
    <div class="row" style="margin-top:10px"><input id="note" class="grow" placeholder="${PLAT === 'windows' ? 'Anotação rápida (Enter salva · N foca aqui)' : 'Anotação rápida'}" aria-label="Anotação rápida"><button id="note-b">Anotar</button></div>
  </section><aside>
    <div class="card"><div class="clock" id="clk">00:00</div>
      <div class="small mute" style="margin-top:8px">Item <span id="ag-n"></span> de ${m.agenda.length}</div>
      <b id="ag-t"></b><div class="bar" id="ag-bar"><i></i></div><div class="small mute" id="ag-time"></div>
      <div class="row" style="margin-top:8px"><button id="prev" class="ghost">◀</button><button id="next" class="grow">Próximo item ▶</button></div>
    </div>
    <div class="marks" style="margin-top:14px">${KINDS.map((k, i) => `<button class="mk" data-mk="${k.k}" style="background:${k.c}">${k.l}<kbd>${i + 1}</kbd></button>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button id="pause" class="grow">Pausar</button><button id="end" class="rec grow">Encerrar</button></div>
    <p class="small mute" style="margin-top:10px">${PLAT === 'windows' ? 'Atalhos: 1–6 marcam · N anota · P pausa' : 'Toque num marcador no exato momento. O trecho da fala é guardado junto.'}</p>
  </aside></div></main>`;
  setSRLabel();
  drawAgenda(); drawTranscript();
  app.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => mark(b.dataset.mk));
  $('#note-b').onclick = addNote;
  $('#note').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } if (e.key === 'Escape') e.target.blur(); };
  $('#next').onclick = () => moveAgenda(1);
  $('#prev').onclick = () => moveAgenda(-1);
  $('#pause').onclick = togglePause;
  $('#end').onclick = endLive;
  $('#sr-t').onclick = () => { if (!SR) return toast('Este navegador não transcreve ao vivo. Use o Edge ou o Chrome.'); L.srOn = !L.srOn; L.srOn ? startSR() : stopSR(); setSRLabel(); };
}
function setSRLabel() { const b = $('#sr-t'); if (b) b.textContent = !SR ? 'Transcrição indisponível' : L.srOn ? 'Transcrição: ligada' : 'Transcrição: desligada'; }

function tick() {
  if (!L) return;
  const e = elapsed();
  const c = $('#clk'); if (c) c.textContent = fmt(e);
  M.duration = e;
  drawAgenda();
}
function drawAgenda() {
  if (!L) return;
  const a = M.agenda[L.ag]; if (!a) return;
  const used = elapsed() - L.agT, max = a.min * 60000, pct = Math.min(100, used / max * 100);
  $('#ag-n').textContent = L.ag + 1; $('#ag-t').textContent = a.title || '(sem título)';
  const bar = $('#ag-bar'); bar.classList.toggle('over', used > max); bar.firstElementChild.style.width = pct + '%';
  $('#ag-time').textContent = fmt(used) + ' de ' + a.min + ' min' + (used > max ? ' — tempo esgotado' : '');
}
function moveAgenda(d) {
  const n = L.ag + d; if (n < 0 || n >= M.agenda.length) return;
  L.ag = n; L.agT = elapsed(); M.agendaLog.push({i: n, t: L.agT}); save(); drawAgenda(); drawTranscript();
}
function drawTranscript() {
  const tr = $('#tr'); if (!tr) return;
  const atBottom = tr.scrollHeight - tr.scrollTop - tr.clientHeight < 60;
  const ev = [...M.transcript.map(x => ({...x, kind: 'fala'})), ...M.marks.map(x => ({...x, kind: 'mark'})), ...(M.agendaLog || []).map(x => ({t: x.t, kind: 'ag', text: M.agenda[x.i]?.title}))].sort((a, b) => a.t - b.t);
  tr.innerHTML = ev.length || L?.interim ? ev.map(x => x.kind === 'fala' ? `<p><time>${fmt(x.t)}</time>${esc(x.text)}</p>`
    : x.kind === 'ag' ? `<p class="small"><b>— ${esc(x.text)} —</b></p>`
    : `<div class="mline" style="border-color:${KL[x.mk].c}"><time>${fmt(x.t)}</time><b>${KL[x.mk].l}</b>${x.note ? ': ' + esc(x.note) : ''}</div>`).join('') + (L?.interim ? `<p class="interim">${esc(L.interim)}</p>` : '')
    : `<p class="mute">${L?.srOn ? 'A transcrição aparece aqui conforme as pessoas falam.' : 'Transcrição desligada. O áudio está sendo gravado normalmente e as marcações aparecem aqui.'}</p>`;
  if (atBottom) tr.scrollTop = tr.scrollHeight;
}
function contextAt(t) {
  const txt = M.transcript.filter(x => x.t >= t - 30000 && x.t <= t + 2000).map(x => x.text).join(' ') + (L?.interim ? ' ' + L.interim : '');
  return txt.trim().slice(-400);
}
function mark(kind) {
  const t = elapsed();
  const mk = {id: uid(), t, mk: kind, note: '', ctx: contextAt(t), item: M.agenda[L.ag]?.title || ''};
  M.marks.push(mk); save(); drawTranscript();
  navigator.vibrate?.(30);
  const n = $('#note'); n.placeholder = `Detalhe da ${KL[kind].l.toLowerCase()} (opcional, Enter salva)`; n.dataset.for = mk.id;
  if (PLAT === 'windows') n.focus();
  toast(KL[kind].l + ' marcada em ' + fmt(t));
}
function addNote() {
  const n = $('#note'), v = n.value.trim(); if (!v) return;
  const target = n.dataset.for && M.marks.find(x => x.id === n.dataset.for);
  if (target && !target.note) target.note = v;
  else M.marks.push({id: uid(), t: elapsed(), mk: 'importante', note: v, ctx: contextAt(elapsed()), item: M.agenda[L.ag]?.title || ''});
  n.value = ''; delete n.dataset.for; n.placeholder = PLAT === 'windows' ? 'Anotação rápida (Enter salva · N foca aqui)' : 'Anotação rápida';
  save(); drawTranscript();
}
function togglePause() {
  if (L.paused) { L.since = performance.now(); L.paused = false; L.rec.resume(); if (L.srOn) startSR(); }
  else { L.acc = elapsed(); L.paused = true; L.rec.pause(); stopSR(); }
  $('#pause').textContent = L.paused ? 'Retomar' : 'Pausar';
  $('#dot').classList.toggle('on', !L.paused); $('#st').textContent = L.paused ? 'Pausada' : 'Gravando';
}
async function endLive() {
  if (!confirm('Encerrar a reunião e ir para a ata?')) return;
  M.duration = elapsed();
  await stopLive();
  M.status = 'encerrada'; M.ended = Date.now();
  M.ata = prefillAta(M);
  save(true);
  review();
}
function stopLive() {
  if (!L) return;
  const l = L;
  clearInterval(l.tick);
  l.srOn = false; try { l.sr?.stop(); } catch {}
  try { l.wake?.release(); } catch {}
  removeEventListener('beforeunload', guard);
  return new Promise(res => {
    if (l.rec.state === 'inactive') { l.stream.getTracks().forEach(t => t.stop()); L = null; return res(); }
    l.rec.onstop = () => { l.stream.getTracks().forEach(t => t.stop()); setTimeout(res, 300); };
    l.rec.stop(); L = null;
  });
}
document.addEventListener('keydown', e => {
  if (!L || PLAT !== 'windows' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const i = +e.key;
  if (i >= 1 && i <= 6) { e.preventDefault(); mark(KINDS[i - 1].k); }
  else if (e.key.toLowerCase() === 'n') { e.preventDefault(); $('#note').focus(); }
  else if (e.key.toLowerCase() === 'p') { e.preventDefault(); togglePause(); }
});

/* ---------- Ata ---------- */
function prefillAta(m) {
  const t = TEMPLATES[m.type], ata = {};
  t.sections.forEach(([k]) => ata[k] = '');
  for (const x of [...m.marks].sort((a, b) => a.t - b.t)) {
    const sec = MARK_TO_SECTION[x.mk]; if (!(sec in ata)) continue;
    const txt = (x.mk === 'prazo' ? 'Prazo: ' : '') + (x.note || x.ctx || '(ver áudio)') + ` [${fmt(x.t)}]`;
    ata[sec] += (ata[sec] ? '\n' : '') + txt;
  }
  return ata;
}

async function review() {
  const m = M, t = TEMPLATES[m.type];
  if (!m.ata || !Object.keys(m.ata).length) m.ata = prefillAta(m);
  const chunks = (await chunksOf(m.id)).sort((a, b) => a.seq - b.seq);
  const audio = chunks.length ? new Blob(chunks.map(c => c.blob), {type: (m.mime || 'audio/webm').split(';')[0]}) : null;
  const url = audio ? URL.createObjectURL(audio) : '';
  const ev = [...m.marks.map(x => ({...x, kind: 'mark'})), ...(m.agendaLog || []).map(x => ({t: x.t, kind: 'ag', text: m.agenda[x.i]?.title}))].sort((a, b) => a.t - b.t);
  app.innerHTML = top(m.title, true) + `<main class="wrap">
  <h1>Ata</h1>
  <p class="mute">${brDate(m.date)} · ${fmt(m.duration || 0)} · ${m.marks.length} marcações · ${m.transcript.length} trechos transcritos</p>
  ${m.status === 'gravando' ? '<div class="warnbox">Esta reunião foi interrompida antes de ser encerrada (app fechado ou queda de energia). O áudio gravado até ali está preservado abaixo.</div>' : ''}
  <div class="row"><button class="pri" id="x-doc">Baixar ata (Word)</button><button id="x-pdf">Imprimir / PDF</button><button id="x-copy">Copiar texto</button><button id="x-ai">Gerar ata com Claude</button></div>
  <div class="grid2" style="margin-top:16px"><section>
    ${t.sections.map(([k, l]) => `<label for="a-${k}">${l}</label><textarea id="a-${k}" data-a="${k}" rows="${k === 'resumo' ? 6 : 4}">${esc(m.ata[k])}</textarea>`).join('')}
    <label for="a-notes">Observações livres</label><textarea id="a-notes">${esc(m.notes)}</textarea>
  </section><section>
    <h2 style="margin-top:0">Áudio</h2>
    ${audio ? `<audio id="au" controls src="${url}" style="width:100%"></audio><div class="row" style="margin-top:8px"><button id="x-audio">Baixar áudio</button><button id="x-txt">Baixar transcrição (.txt)</button></div>` : '<p class="mute">Sem áudio gravado.</p>'}
    <h2>Linha do tempo</h2><p class="small mute">Toque num item para ouvir aquele trecho (começa 15 s antes).</p>
    <div class="tl">${ev.map(x => x.kind === 'ag' ? `<button class="ev" data-t="${x.t}"><time>${fmt(x.t)}</time><b>Pauta:</b> ${esc(x.text)}</button>` : `<button class="ev" data-t="${x.t}"><time>${fmt(x.t)}</time><span><b style="color:${KL[x.mk].c}">${KL[x.mk].l}</b> ${esc(x.note)}${x.ctx ? `<br><span class="small mute">“…${esc(x.ctx.slice(-200))}”</span>` : ''}</span></button>`).join('') || '<p class="mute">Nenhuma marcação.</p>'}</div>
    <h2>Transcrição</h2>
    <div class="transcript" style="height:40vh">${m.transcript.map(x => `<p><time>${fmt(x.t)}</time>${esc(x.text)}</p>`).join('') || '<p class="mute">Sem transcrição.</p>'}</div>
    <div class="row" style="margin-top:24px"><button id="x-reset" class="ghost">Refazer pré-preenchimento</button><button id="x-del" class="ghost" style="color:var(--rec)">Excluir reunião</button></div>
  </section></div></main><div id="print"></div>`;
  app.querySelector('main').addEventListener('input', e => { if (e.target.dataset.a) m.ata[e.target.dataset.a] = e.target.value; if (e.target.id === 'a-notes') m.notes = e.target.value; save(); });
  $('#back').onclick = () => { save(true); URL.revokeObjectURL(url); home(); };
  const au = $('#au');
  if (au) fixDuration(au);
  app.querySelectorAll('.ev').forEach(b => b.onclick = () => { if (!au) return; au.currentTime = Math.max(0, (+b.dataset.t - 15000) / 1000); au.play().catch(() => {}); });
  const base = safeName(`Ata - ${m.title} - ${brDate(m.date).replaceAll('/', '-')}`);
  $('#x-doc').onclick = () => download(new Blob(['\ufeff' + ataHTML(m, true)], {type: 'application/msword'}), base + '.doc');
  $('#x-pdf').onclick = () => { $('#print').innerHTML = ataHTML(m, false); print(); };
  $('#x-copy').onclick = () => copy(ataText(m), 'Ata copiada');
  $('#x-ai').onclick = () => aiDialog(m);
  if (audio) {
    $('#x-audio').onclick = () => download(audio, safeName(`Audio - ${m.title} - ${m.date}`) + (audio.type.includes('mp4') ? '.m4a' : '.webm'));
    $('#x-txt').onclick = () => download(new Blob([m.transcript.map(x => `[${fmt(x.t)}] ${x.text}`).join('\n')], {type: 'text/plain'}), safeName(`Transcricao - ${m.title}`) + '.txt');
  }
  $('#x-reset').onclick = () => { if (confirm('Substituir o texto da ata pelo pré-preenchimento a partir das marcações?')) { m.ata = prefillAta(m); save(true); review(); } };
  $('#x-del').onclick = async () => { if (!confirm('Excluir esta reunião, com áudio e ata, deste aparelho? Não dá para desfazer.')) return; await delMeeting(m.id); M = null; toast('Reunião excluída'); home(); };
}
/* Gravações do Chrome/Edge vêm sem duração; força o cálculo para permitir pular no áudio. */
function fixDuration(au) {
  au.addEventListener('loadedmetadata', () => {
    if (au.duration !== Infinity) return;
    au.currentTime = 1e7;
    au.addEventListener('timeupdate', function f() { au.removeEventListener('timeupdate', f); au.currentTime = 0; });
  }, {once: true});
}
const safeName = s => s.replace(/[\\/:*?"<>|]+/g, '').slice(0, 120);
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
async function copy(text, ok) { try { await navigator.clipboard.writeText(text); toast(ok); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast(ok); } }

function headerInfo(m) {
  const t = TEMPLATES[m.type];
  return [['Tipo', t.l], ['Data', brDate(m.date)], ['Duração', fmt(m.duration || 0)], ...t.extra.map(([k, l]) => [l, m.extra[k]]), ['Participantes', (m.participants || '').split('\n').filter(Boolean).join('; ')], ['Objetivo', m.objective]].filter(x => x[1]);
}
function ataText(m) {
  const t = TEMPLATES[m.type];
  return `ATA — ${m.title}\n\n` + headerInfo(m).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n\nPauta:\n' + m.agenda.map((a, i) => `${i + 1}. ${a.title}`).join('\n') + '\n\n' +
    t.sections.filter(([k]) => (m.ata[k] || '').trim()).map(([k, l]) => `${l.toUpperCase()}\n${m.ata[k].trim()}`).join('\n\n') + (m.notes ? `\n\nOBSERVAÇÕES\n${m.notes}` : '');
}
function ataHTML(m, full) {
  const t = TEMPLATES[m.type];
  const body = `<h1 style="font-size:18pt;margin:0 0 4pt">Ata de reunião</h1><p style="font-size:13pt;margin:0 0 12pt"><b>${esc(m.title)}</b></p>
  <table style="border-collapse:collapse;width:100%;margin-bottom:12pt">${headerInfo(m).map(([k, v]) => `<tr><td style="padding:3pt 8pt 3pt 0;width:28%;vertical-align:top"><b>${esc(k)}</b></td><td style="padding:3pt 0">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>
  <h2 style="font-size:13pt;border-bottom:1px solid #999">Pauta</h2><ol>${m.agenda.map(a => `<li>${esc(a.title)}</li>`).join('')}</ol>
  ${t.sections.filter(([k]) => (m.ata[k] || '').trim()).map(([k, l]) => `<h2 style="font-size:13pt;border-bottom:1px solid #999">${esc(l)}</h2>${k === 'resumo' ? `<p>${esc(m.ata[k].trim()).replace(/\n/g, '<br>')}</p>` : `<ul>${m.ata[k].trim().split('\n').filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`}`).join('')}
  ${m.notes ? `<h2 style="font-size:13pt;border-bottom:1px solid #999">Observações</h2><p>${esc(m.notes).replace(/\n/g, '<br>')}</p>` : ''}
  <p style="margin-top:18pt;font-size:9pt;color:#555">Registro elaborado a partir de gravação e anotações feitas durante a reunião. Documento sob sigilo profissional.</p>`;
  return full ? `<html><head><meta charset="utf-8"><style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.4}</style></head><body>${body}</body></html>` : body;
}

function aiDialog(m) {
  const t = TEMPLATES[m.type];
  const prompt = `Você vai redigir a ata de uma ${t.l.toLowerCase()} de um escritório de advocacia, em português, com linguagem clara e objetiva.
Use apenas as informações abaixo. Não invente nada; quando algo estiver incompleto, escreva "[a confirmar]".
Organize nestas seções: ${t.sections.map(s => s[1]).join('; ')}.
Nas tarefas, use o formato "o quê — responsável — prazo". Dê prioridade às MARCAÇÕES: foram feitas no momento exato em que o ponto foi dito.

DADOS DA REUNIÃO
${headerInfo(m).map(([k, v]) => `${k}: ${v}`).join('\n')}
Pauta: ${m.agenda.map(a => a.title).join(' | ')}

MARCAÇÕES (horário — tipo — nota — trecho da fala)
${m.marks.map(x => `[${fmt(x.t)}] ${KL[x.mk].l} — ${x.note || '-'} — "${x.ctx || ''}"`).join('\n') || '(nenhuma)'}

ANOTAÇÕES ATUAIS DA ATA
${t.sections.map(([k, l]) => `${l}: ${m.ata[k] || '-'}`).join('\n')}

TRANSCRIÇÃO
${m.transcript.map(x => `[${fmt(x.t)}] ${x.text}`).join('\n') || '(sem transcrição)'}`;
  const d = document.createElement('div');
  d.className = 'dialog';
  d.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="Gerar ata com Claude"><h2 style="margin-top:0">Gerar ata com Claude</h2>
  <div class="warnbox small"><b>Sigilo:</b> o texto da reunião sairá deste aparelho e irá para a sua conta do Claude. Faça isso só com reuniões em que esse uso é aceitável, e de preferência num Projeto do escritório.</div>
  <ol class="small"><li>Toque em <b>Copiar e abrir o Claude</b>.</li><li>Cole no Claude e envie.</li><li>Copie a ata que ele devolver e cole no campo abaixo.</li></ol>
  <div class="row"><button class="pri" id="ai-go">Copiar e abrir o Claude</button></div>
  <label for="ai-back">Ata devolvida pelo Claude</label><textarea id="ai-back" rows="8" placeholder="Cole aqui"></textarea>
  <div class="row" style="margin-top:12px"><button class="pri" id="ai-use">Usar como resumo da ata</button><button id="ai-close" class="ghost">Fechar</button></div></div>`;
  document.body.append(d);
  d.querySelector('#ai-go').onclick = async () => { await copy(prompt, 'Conteúdo copiado'); window.open('https://claude.ai/new', '_blank'); };
  d.querySelector('#ai-close').onclick = () => d.remove();
  d.querySelector('#ai-use').onclick = () => { const v = d.querySelector('#ai-back').value.trim(); if (!v) return; m.ata.resumo = v; save(true); d.remove(); review(); toast('Ata atualizada'); };
}

/* ---------- Início ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
if (!window.MediaRecorder || !navigator.mediaDevices) app.insertAdjacentHTML('beforebegin', '<div class="warnbox wrap">Este navegador não grava áudio. No Windows use Edge ou Chrome; no iPad use o Safari (iPadOS 16 ou mais recente).</div>');
home().catch(e => app.innerHTML = '<p class="wrap">Erro ao abrir o armazenamento local: ' + esc(e.message) + '</p>');
}

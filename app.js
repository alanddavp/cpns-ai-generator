'use strict';
/* ===== Util & data ===== */
const K = { bank: 'cpns_bank', hist: 'cpns_hist', sess: 'cpns_sess' };
const MATERI = {
  TWK: ['Pancasila', 'UUD 1945', 'NKRI', 'Bhinneka Tunggal Ika', 'Nasionalisme', 'Integritas', 'Bela Negara', 'Pilar Negara', 'Bahasa Indonesia', 'Sejarah Nasional'],
  TIU: ['Verbal Analogi', 'Verbal Silogisme', 'Verbal Analitis', 'Numerik Deret', 'Numerik Aritmatika', 'Numerik Perbandingan', 'Figural'],
  TKP: ['Pelayanan Publik', 'Jejaring Kerja', 'Sosial Budaya', 'Teknologi Informasi', 'Profesionalisme', 'Anti Radikalisme']
};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Penyimpanan penuh'); } };
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200); }

const S = {
  tab: 'home', bank: load(K.bank, []), hist: load(K.hist, []), exam: load(K.sess, null),
  ai: 'ChatGPT', pr: { cat: 'TWK', materi: MATERI.TWK[0], n: 10, lvl: 'Sedang' },
  flt: 'ALL', txt: '', rep: null, res: null
};

/* ===== Generator prompt ===== */
function promptText() {
  const { cat, materi, n, lvl } = S.pr, tkp = cat === 'TKP';
  const ex = tkp
    ? `{"kategori":"TKP","materi":"${materi}","tingkat":"${lvl}","soal":"...","opsi":["...","...","...","...","..."],"skor":[5,4,3,2,1],"pembahasan":"..."}`
    : `{"kategori":"${cat}","materi":"${materi}","tingkat":"${lvl}","soal":"...","opsi":["...","...","...","...","..."],"jawaban":"A","pembahasan":"..."}`;
  return `Kamu adalah penyusun soal SKD CPNS (CAT BKN) yang berpengalaman.
Buat ${n} soal ${cat} dengan materi "${materi}", tingkat kesulitan ${lvl}.

Aturan:
- Bahasa Indonesia baku, gaya soal SKD CPNS terbaru.
- Setiap soal punya tepat 5 opsi (urutan A sampai E), tanpa awalan huruf di teks opsi.
- ${tkp ? 'TKP tidak punya satu jawaban benar. Isi "skor" dengan 5 angka (1-5) sesuai urutan opsi; tiap angka dipakai satu kali.' : 'Isi "jawaban" dengan satu huruf A-E.'}
- Pembahasan 2-3 kalimat yang menjelaskan alasannya.
- Setiap soal berbeda topik dan tidak mengulang.
- Tampilkan dalam satu blok kode json agar mudah disalin.${S.ai === 'Claude' ? '\n- Jika terlalu panjang, bagi per 10 soal dan lanjutkan saat saya mengetik "lanjut".' : ''}

Keluarkan HANYA JSON array yang valid, tanpa teks lain, dengan format:
[${ex}]`;
}

/* ===== Import, QC, duplikat ===== */
const words = s => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
function sim(a, b) { const A = new Set(a), B = new Set(b); if (!A.size || !B.size) return 0; let i = 0; A.forEach(w => B.has(w) && i++); return i / (A.size + B.size - i); }
function parse(t) {
  t = t.replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('['), b = t.lastIndexOf(']');
  if (a < 0 || b < a) throw Error('array JSON ([ ... ]) tidak ditemukan');
  return JSON.parse(t.slice(a, b + 1));
}
function validate(o) {
  const e = [], k = String(o.kategori || '').toUpperCase();
  if (!MATERI[k]) e.push('kategori harus TWK/TIU/TKP');
  if (typeof o.soal !== 'string' || o.soal.trim().length < 15) e.push('soal terlalu pendek');
  if (!Array.isArray(o.opsi) || o.opsi.length !== 5 || o.opsi.some(x => !String(x).trim())) e.push('opsi harus 5 isian');
  let j, skor;
  if (k === 'TKP') { skor = o.skor; if (!Array.isArray(skor) || skor.length !== 5 || skor.some(x => !(x >= 1 && x <= 5))) e.push('skor harus 5 angka 1-5'); }
  else if (MATERI[k]) { const s = String(o.jawaban || '').trim().toUpperCase(); j = s.length === 1 ? 'ABCDE'.indexOf(s) : -1; if (j < 0) e.push('jawaban harus A-E'); }
  if (!o.pembahasan || String(o.pembahasan).trim().length < 10) e.push('pembahasan kosong');
  if (e.length) return { e };
  return { q: { id: uid(), kategori: k, materi: String(o.materi || 'Umum'), tingkat: String(o.tingkat || 'Sedang'), soal: o.soal.trim(), opsi: o.opsi.map(x => String(x).trim()), jawaban: j, skor, pembahasan: String(o.pembahasan).trim() } };
}
function check(arr) {
  const ok = [], bad = [], dup = [], pool = S.bank.map(q => words(q.soal));
  arr.forEach((o, i) => {
    const r = validate(o || {});
    if (r.e) return bad.push(`#${i + 1}: ${r.e.join(', ')}`);
    const w = words(r.q.soal);
    if (pool.some(p => sim(p, w) >= 0.8)) return dup.push(`#${i + 1}: ${r.q.soal.slice(0, 60)}...`);
    pool.push(w); ok.push(r.q);
  });
  return { ok, bad, dup };
}

/* ===== Simulasi ===== */
const pts = (q, a) => a == null ? 0 : q.kategori === 'TKP' ? q.skor[a] : (a === q.jawaban ? 5 : 0);
const fmt = s => { s = Math.max(0, s); const h = s / 3600 | 0, m = s % 3600 / 60 | 0; return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const persist = () => save(K.sess, S.exam);
function start() {
  const c = $('#sc').value, n = +$('#sn').value || 10, m = +$('#sm').value || 30;
  const pool = S.bank.filter(q => c === 'ALL' || q.kategori === c);
  if (!pool.length) return toast('Bank soal kosong untuk pilihan ini');
  const qs = shuffle(pool).slice(0, n);
  S.exam = { qs, ans: qs.map(() => null), dbt: qs.map(() => false), i: 0, start: Date.now(), end: Date.now() + m * 60000, grid: false };
  persist(); render();
}
function finish() {
  const e = S.exam; if (!e) return;
  const by = {}; let total = 0;
  e.qs.forEach((q, i) => {
    const b = by[q.kategori] ??= { s: 0, max: 0, ok: 0, n: 0 }, sc = pts(q, e.ans[i]);
    b.n++; b.max += 5; b.s += sc; total += sc; if (sc === 5) b.ok++;
  });
  S.hist.unshift({ t: Date.now(), dur: Math.round((Date.now() - e.start) / 1000), by, total, qs: e.qs, ans: e.ans });
  S.hist = S.hist.slice(0, 15); save(K.hist, S.hist);
  S.exam = null; localStorage.removeItem(K.sess);
  S.tab = 'sim'; S.res = 0; render();
}
function tm() {
  const e = S.exam; if (!e) return;
  const s = Math.ceil((e.end - Date.now()) / 1000);
  if (s <= 0) { toast('Waktu habis'); return finish(); }
  const el = $('#tm'); if (el) { el.textContent = fmt(s); el.classList.toggle('low', s < 300); }
}
setInterval(tm, 1000);

/* ===== Tampilan ===== */
const V = {};
const histList = n => S.hist.length ? S.hist.slice(0, n).map((h, i) =>
  `<div class="item"><span>${new Date(h.t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}<br><span class="muted">${h.qs.length} soal</span></span><span><b>${h.total}</b> <button class="btn alt" style="padding:6px 12px" data-act="res" data-i="${i}">Lihat</button></span></div>`).join('')
  : '<p class="muted">Belum ada latihan.</p>';
const opts = (a, v) => a.map(x => `<option ${x == v ? 'selected' : ''}>${x}</option>`).join('');

V.home = () => {
  const c = k => S.bank.filter(q => q.kategori === k).length;
  return `<h2>Beranda</h2>
<div class="grid3">${['TWK', 'TIU', 'TKP'].map(k => `<div class="stat"><b>${c(k)}</b><span>soal ${k}</span></div>`).join('')}</div>
<div class="card" style="margin-top:12px"><b>${S.bank.length} soal di bank</b>
<p class="muted">${S.bank.length ? 'Siap untuk simulasi.' : 'Buat soal dengan generator prompt, lalu import hasilnya.'}</p>
<div class="row"><button class="btn" data-act="tab" data-t="sim">Mulai simulasi</button><button class="btn alt" data-act="tab" data-t="prompt">Buat soal</button></div></div>
<div class="card"><b>Riwayat terbaru</b>${histList(5)}</div>`;
};

V.prompt = () => {
  const p = S.pr;
  return `<h2>Generator Prompt</h2>
<div class="seg">${['ChatGPT', 'Claude'].map(a => `<button class="${S.ai === a ? 'on' : ''}" data-act="ai" data-v="${a}">${a}</button>`).join('')}</div>
<div class="card"><label>Kategori</label><select data-bind="cat">${opts(['TWK', 'TIU', 'TKP'], p.cat)}</select>
<label>Materi</label><select data-bind="materi">${opts(MATERI[p.cat], p.materi)}</select>
<div class="row"><div><label>Jumlah soal</label><input type="number" min="1" max="30" value="${p.n}" data-bind="n"></div>
<div><label>Tingkat</label><select data-bind="lvl">${opts(['Mudah', 'Sedang', 'Sulit'], p.lvl)}</select></div></div></div>
<div class="card"><label>Prompt untuk ${S.ai}</label><textarea id="po" readonly>${esc(promptText())}</textarea>
<div class="row"><button class="btn" data-act="copy">Salin prompt</button><a class="btn alt" target="_blank" rel="noopener" href="${S.ai === 'Claude' ? 'https://claude.ai/new' : 'https://chatgpt.com/'}">Buka ${S.ai}</a></div>
<p class="muted" style="margin-top:8px">Tempel prompt di ${S.ai}, lalu salin hasil JSON ke menu Import.</p></div>`;
};

V.imp = () => {
  const r = S.rep;
  return `<h2>Import JSON</h2>
<div class="card"><label>Tempel JSON dari ChatGPT atau Claude</label>
<textarea id="imp" placeholder='[{"kategori":"TWK","soal":"...","opsi":[...],"jawaban":"A","pembahasan":"..."}]'>${esc(S.txt)}</textarea>
<div class="row"><button class="btn" data-act="check">Periksa</button><button class="btn alt" data-act="clr">Bersihkan</button></div></div>
${r ? `<div class="card rep"><b>Hasil pemeriksaan</b><p class="g">${r.ok.length} soal lolos QC</p>
${r.dup.length ? `<p class="y">${r.dup.length} duplikat dilewati<br>${r.dup.map(esc).join('<br>')}</p>` : ''}
${r.bad.length ? `<p class="r">${r.bad.length} masalah ditemukan<br>${r.bad.map(esc).join('<br>')}</p>` : ''}
${r.ok.length ? `<div class="row"><button class="btn" data-act="commit">Simpan ${r.ok.length} soal ke bank</button></div>` : ''}</div>` : ''}`;
};

V.bank = () => {
  const l = S.bank.filter(q => S.flt === 'ALL' || q.kategori === S.flt);
  return `<h2>Bank Soal (${S.bank.length})</h2>
<div class="seg">${['ALL', 'TWK', 'TIU', 'TKP'].map(f => `<button class="${S.flt === f ? 'on' : ''}" data-act="flt" data-v="${f}">${f === 'ALL' ? 'Semua' : f}</button>`).join('')}</div>
<div class="card">${l.length ? l.map(q => `<details><summary>[${q.kategori}] ${esc(q.soal.slice(0, 90))}${q.soal.length > 90 ? '...' : ''}</summary>
<p class="muted">${esc(q.materi)}, tingkat ${esc(q.tingkat)}</p>
<p style="margin:8px 0;white-space:pre-wrap">${esc(q.soal)}</p>
${q.opsi.map((o, k) => `<p>${'ABCDE'[k]}. ${esc(o)} <b class="muted">${q.kategori === 'TKP' ? '(skor ' + q.skor[k] + ')' : q.jawaban === k ? '(benar)' : ''}</b></p>`).join('')}
<div class="exp">${esc(q.pembahasan)}</div>
<div class="row"><button class="btn bad" data-act="del" data-id="${q.id}">Hapus soal</button></div></details>`).join('') : '<p class="muted">Belum ada soal. Import JSON dulu.</p>'}</div>
<div class="row"><button class="btn alt" data-act="exp">Salin semua (JSON)</button><button class="btn bad" data-act="delall">Hapus semua</button></div>`;
};

V.sim = () => S.res != null && S.hist[S.res] ? resView(S.hist[S.res]) :
  `<h2>Simulasi CAT</h2>
<div class="card"><label>Kategori</label><select id="sc"><option value="ALL">Campuran</option><option>TWK</option><option>TIU</option><option>TKP</option></select>
<div class="row"><div><label>Jumlah soal</label><input id="sn" type="number" min="1" max="110" value="20"></div>
<div><label>Waktu (menit)</label><input id="sm" type="number" min="1" max="120" value="30"></div></div>
<div class="row"><button class="btn" data-act="start">Mulai</button></div></div>
<div class="card"><b>Riwayat latihan</b>${histList(15)}</div>`;

function resView(h) {
  return `<h2>Hasil latihan</h2>
<div class="card"><div class="stat" style="border:0"><b>${h.total}</b><span>skor total, waktu ${h.dur / 60 | 0} menit ${h.dur % 60} detik</span></div>
${Object.entries(h.by).map(([k, b]) => `<div class="item"><span><b>${k}</b> <span class="muted">${b.ok}/${b.n} tepat</span></span><b>${b.s}/${b.max}</b></div>`).join('')}</div>
<h2>Pembahasan</h2>${h.qs.map((q, i) => reviewItem(q, h.ans[i], i)).join('')}
<div class="row"><button class="btn" data-act="back">Kembali</button></div>`;
}
function reviewItem(q, a, i) {
  const tkp = q.kategori === 'TKP';
  return `<div class="card"><div class="exbar"><b>${i + 1}</b><span class="tag">${q.kategori}</span><span class="muted" style="margin-left:auto">${a == null ? 'Tidak dijawab' : 'Skor ' + pts(q, a)}</span></div>
<p style="white-space:pre-wrap;margin-bottom:8px">${esc(q.soal)}</p>
<div class="opts">${q.opsi.map((o, k) => {
    const good = tkp ? q.skor[k] === 5 : q.jawaban === k;
    const cls = good ? 'ok' : a === k ? (tkp ? 'sel' : 'no') : '';
    return `<div class="opt ${cls}"><i>${'ABCDE'[k]}</i><span>${esc(o)}${tkp ? ` (skor ${q.skor[k]})` : ''}${a === k ? ' (pilihanmu)' : ''}</span></div>`;
  }).join('')}</div><div class="exp">${esc(q.pembahasan)}</div></div>`;
}

function examView() {
  const e = S.exam, q = e.qs[e.i];
  const grid = `<div class="card"><b>Daftar soal</b><div class="map">${e.qs.map((_, i) => `<button class="${e.dbt[i] ? 'd' : e.ans[i] != null ? 'a' : ''} ${i === e.i ? 'c' : ''}" data-act="jump" data-i="${i}">${i + 1}</button>`).join('')}</div><p class="muted">Hijau sudah dijawab, kuning ragu-ragu.</p></div>`;
  return `<div class="exbar"><b>${e.i + 1}/${e.qs.length}</b><span class="tag">${q.kategori}</span><span id="tm" class="tm"></span><button class="btn bad" data-act="end">Selesai</button></div>
<div class="card q">${esc(q.soal)}</div>
<div class="opts">${q.opsi.map((o, k) => `<button class="opt ${e.ans[e.i] === k ? 'sel' : ''}" data-act="pick" data-k="${k}"><i>${'ABCDE'[k]}</i><span>${esc(o)}</span></button>`).join('')}</div>
${e.grid ? grid : ''}<div style="height:70px"></div>
<div class="exnav"><button data-act="prev">Sebelumnya</button><button class="warn ${e.dbt[e.i] ? 'on' : ''}" data-act="dbt">Ragu</button><button data-act="grid">Daftar</button><button data-act="next">Berikutnya</button></div>`;
}

function render(top = true) {
  document.body.classList.toggle('exam', !!S.exam);
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.t === S.tab));
  $('#view').innerHTML = S.exam ? examView() : (V[S.tab] || V.home)();
  if (S.exam) tm();
  if (top) window.scrollTo(0, 0);
}

/* ===== Aksi ===== */
const go = n => { const e = S.exam; e.i = Math.min(e.qs.length - 1, Math.max(0, e.i + n)); persist(); render(); };
const A = {
  tab: d => { S.tab = d.t; S.res = null; render(); },
  ai: d => { S.ai = d.v; render(false); },
  copy: () => { const t = $('#po'); t.select(); (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).catch(() => document.execCommand('copy')).finally(() => toast('Prompt disalin')); },
  check: () => {
    S.txt = $('#imp').value;
    try { S.rep = check(parse(S.txt)); } catch (err) { S.rep = { ok: [], dup: [], bad: ['JSON tidak valid: ' + err.message] }; }
    render(false);
  },
  clr: () => { S.txt = ''; S.rep = null; render(false); },
  commit: () => { S.bank.push(...S.rep.ok); save(K.bank, S.bank); toast(S.rep.ok.length + ' soal disimpan'); S.rep = null; S.txt = ''; S.tab = 'bank'; render(); },
  flt: d => { S.flt = d.v; render(false); },
  del: d => { if (confirm('Hapus soal ini?')) { S.bank = S.bank.filter(q => q.id !== d.id); save(K.bank, S.bank); render(false); } },
  delall: () => { if (confirm('Hapus SEMUA soal di bank?')) { S.bank = []; save(K.bank, S.bank); render(false); } },
  exp: () => navigator.clipboard.writeText(JSON.stringify(S.bank, null, 1)).then(() => toast('JSON bank soal disalin')),
  start,
  res: d => { S.tab = 'sim'; S.res = +d.i; render(); },
  back: () => { S.res = null; render(); },
  pick: d => { S.exam.ans[S.exam.i] = +d.k; persist(); render(false); },
  prev: () => go(-1),
  next: () => go(1),
  dbt: () => { S.exam.dbt[S.exam.i] = !S.exam.dbt[S.exam.i]; persist(); render(false); },
  grid: () => { S.exam.grid = !S.exam.grid; render(false); },
  jump: d => { S.exam.i = +d.i; S.exam.grid = false; persist(); render(); },
  end: () => { const n = S.exam.ans.filter(a => a == null).length; if (confirm(n ? `${n} soal belum dijawab. Akhiri simulasi?` : 'Akhiri simulasi?')) finish(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) A[b.dataset.act]?.(b.dataset, b); });
document.addEventListener('input', e => { if (e.target.id === 'imp') S.txt = e.target.value; });
document.addEventListener('change', e => {
  const k = e.target.dataset.bind; if (!k) return;
  S.pr[k] = k === 'n' ? Math.min(30, Math.max(1, +e.target.value || 10)) : e.target.value;
  if (k === 'cat') S.pr.materi = MATERI[S.pr.cat][0];
  render(false);
});

render();

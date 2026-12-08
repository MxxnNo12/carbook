'use strict';

/* =====================================================================
 * สมุดรถ (CarBook) — หน้าเว็บ
 * ตั้งค่า: แก้ API_URL ให้เป็น URL ของ Web App (Apps Script) แล้วอัปขึ้น GitHub Pages
 * ===================================================================== */
const API_URL = 'https://script.google.com/macros/s/AKfycbzlGnG3LA9HIAsm3DRqPsnyhNTM77R-tEwKsl2VsuMO27Kp-QaDrGL_KJKy6IcFwYi2DA/exec';
const NEAR_KM = 1000;   // ใกล้ถึงกำหนดเมื่อเหลือไม่เกิน (กม.)
const NEAR_DAYS = 30;   // ใกล้ถึงกำหนดเมื่อเหลือไม่เกิน (วัน)

/* ---------------------------------------------------------------------
 * ตารางบำรุงรักษา — อ้างอิงคู่มือ Honda Click160 (หน้า 76-77)
 * I = ตรวจ/ปรับ/หล่อลื่น/เปลี่ยนถ้าจำเป็น, R = เปลี่ยน, C = ทำความสะอาด
 * คอลัมน์เป็นพันกม. เกิน 36,000 กม. ให้วนซ้ำตามช่วงเดิม
 * ------------------------------------------------------------------- */
const COLS = [1, 6, 12, 18, 24, 30, 36];
const FROM6 = [6, 12, 18, 24, 30, 36];

function mk(id, name, o) {
  o = o || {};
  const marks = {};
  ['I', 'R', 'C'].forEach(function (t) {
    (o[t] || []).forEach(function (k) { marks[k] = t; });
  });
  return { id: id, name: name, pre: !!o.pre, marks: marks, annual: o.annual || '', years: o.years || 0, note: o.note || '' };
}

const SCHEDULE = [
  mk('fuelline', 'สายน้ำมันเชื้อเพลิง', { I: FROM6, annual: 'I' }),
  mk('fuellevel', 'ระดับน้ำมันเชื้อเพลิง', { pre: true }),
  mk('throttle', 'การทำงานของคันเร่ง', { pre: true, I: FROM6, annual: 'I' }),
  mk('aircleaner', 'ไส้กรองอากาศ', { R: [18, 36], note: 'ขี่ในที่เปียกหรือฝุ่นมาก ให้ทำถี่ขึ้น' }),
  mk('breather', 'ท่อระบายอากาศเรือนเครื่อง', { C: FROM6, note: 'ขี่ตอนฝนตกหรือบิดคันเร่งสุด ให้ทำถี่ขึ้น' }),
  mk('sparkplug', 'หัวเทียน', { I: [6, 18, 30], R: [12, 24, 36] }),
  mk('valve', 'ระยะห่างวาล์ว', { I: FROM6 }),
  mk('oil', 'น้ำมันเครื่อง', { pre: true, R: COLS, annual: 'R', years: 1 }),
  mk('strainer', 'ตะแกรงกรองน้ำมันเครื่อง', { C: [12, 24, 36] }),
  mk('idle', 'รอบเดินเบา', { I: COLS, annual: 'I' }),
  mk('coolant', 'น้ำยาหม้อน้ำ', { pre: true, I: [12, 24, 36], annual: 'I', years: 3 }),
  mk('cooling', 'ระบบระบายความร้อน', { I: [12, 24, 36], annual: 'I' }),
  mk('belt', 'สายพานขับเคลื่อน', { I: [12, 36], R: [24] }),
  mk('finaldrive', 'น้ำมันเฟืองท้าย', { years: 2 }),
  mk('battery', 'แบตเตอรี่', { I: FROM6, annual: 'I' }),
  mk('brakefluid', 'น้ำมันเบรก', { pre: true, I: FROM6, annual: 'I', years: 2 }),
  mk('brakepads', 'ความสึกของผ้าเบรก', { pre: true, I: FROM6, annual: 'I' }),
  mk('brakesys', 'ระบบเบรก', { pre: true, I: COLS, annual: 'I' }),
  mk('brakelock', 'ระบบล็อกเบรก', { I: FROM6 }),
  mk('headlight', 'การส่องสว่างไฟหน้า', { I: FROM6, annual: 'I' }),
  mk('lights', 'ไฟ/แตร', { pre: true }),
  mk('clutch', 'ความสึกของผ้าคลัตช์', { I: [12, 24, 36] }),
  mk('sidestand', 'ขาตั้งข้าง', { pre: true, I: FROM6, annual: 'I' }),
  mk('suspension', 'ระบบกันสะเทือน', { I: FROM6, annual: 'I' }),
  mk('nuts', 'น็อต สลักเกลียว ตัวยึด', { I: [1, 12, 24, 36], annual: 'I' }),
  mk('wheels', 'ล้อ/ยาง', { pre: true, I: FROM6, annual: 'I' }),
  mk('steering', 'ลูกปืนคอ', { I: [12, 24, 36], annual: 'I' })
];
const ITEM = {};
SCHEDULE.forEach(function (it) { ITEM[it.id] = it; });

// รายการที่ให้ระบบเตือนรอบเปลี่ยน
const REMIND_IDS = ['oil', 'aircleaner', 'sparkplug', 'belt', 'coolant', 'brakefluid', 'finaldrive'];

const ACTION_LABEL = { '': '—', I: 'ตรวจ', R: 'เปลี่ยน', C: 'ทำความสะอาด' };
const TYPE_LABEL = { round: 'เช็กตามระยะ', part: 'เปลี่ยนอะไหล่', repair: 'ซ่อม', symptom: 'อาการ/ปัญหา', other: 'อื่นๆ', renew: 'ภาษี/พ.ร.บ./ประกัน' };
const KINDS = [
  { id: 'tax', name: 'ภาษีรถ' },
  { id: 'cmi', name: 'พ.ร.บ.' },
  { id: 'ins', name: 'ประกันภัย' }
];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const STATUS_TXT = { ok: 'ปกติ', soon: 'ใกล้ถึง', over: 'เลยกำหนด', unknown: 'ยังไม่มีบันทึก' };
const RANK = { ok: 0, soon: 1, over: 2 };

/* ---------------------------------------------------------------------
 * คำนวณรอบ
 * ------------------------------------------------------------------- */
function colOf(km) {
  if (km <= 36000) return km / 1000;
  const n = km / 6000;
  return (((n - 1) % 6) + 1) * 6;
}
function roundKm(i) { return i === 0 ? 1000 : i * 6000; }
function roundIdx(km) { return km <= 1000 ? 0 : Math.round(km / 6000); }
function idxOfOdo(odo) { return odo >= 6000 ? Math.floor(odo / 6000) : 0; }
function nextRoundAfter(km) {
  if (km < 1000) return 1000;
  if (km < 6000) return 6000;
  return (Math.floor(km / 6000) + 1) * 6000;
}
function nextRoundAtOrAfter(odo) {
  if (odo <= 1000) return 1000;
  if (odo <= 6000) return 6000;
  return Math.ceil(odo / 6000) * 6000;
}
function nextDueKm(item, afterOdo) {
  let r = nextRoundAfter(afterOdo);
  for (let i = 0; i < 80; i++) {
    if (item.marks[colOf(r)] === 'R') return r;
    r = nextRoundAfter(r);
  }
  return null;
}

/* ---------------------------------------------------------------------
 * เครื่องมือทั่วไป
 * ------------------------------------------------------------------- */
const $ = function (s, r) { return (r || document).querySelector(s); };
const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
const esc = function (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};
const num = function (n) { return (Number(n) || 0).toLocaleString('th-TH'); };
const pad = function (n) { return String(n).padStart(2, '0'); };
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function todayStr() { return ymd(new Date()); }
function parseD(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function fmtD(s) {
  const d = parseD(s);
  return d ? d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-';
}
function addYears(s, n) {
  const d = parseD(s);
  if (!d) return null;
  d.setFullYear(d.getFullYear() + n);
  return ymd(d);
}
function daysUntil(s) {
  const d = parseD(s);
  if (!d) return null;
  return Math.round((d - parseD(todayStr())) / 86400000);
}
function badge(s) { return '<span class="badge b-' + s + '">' + STATUS_TXT[s] + '</span>'; }

const store = {
  get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
};

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
}
function errText(e) {
  const m = (e && e.message) || '';
  if (m === 'PIN_WRONG') return 'PIN ไม่ถูกต้อง';
  if (m === 'LOCKED') return 'ใส่ PIN ผิดหลายครั้ง รอ 10 นาทีแล้วลองใหม่';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตและ API_URL';
  return m || 'เกิดข้อผิดพลาด';
}

/* ---------------------------------------------------------------------
 * API
 * ------------------------------------------------------------------- */
const state = {
  pin: '', cars: [], logs: [], renewals: [], carId: '', tab: 'home',
  filter: 'all', bookPage: null, bookView: 'record', expScope: 'car', expYear: String(new Date().getFullYear())
};

async function api(action, payload) {
  const body = Object.assign({ action: action, pin: state.pin }, payload || {});
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'error');
  return data;
}

async function loadAll() {
  const d = await api('getAll');
  state.cars = d.cars || [];
  state.logs = d.logs || [];
  state.renewals = d.renewals || [];
  const saved = store.get('carbook.car');
  if (!state.cars.some(function (c) { return c.id === state.carId; })) {
    state.carId = state.cars.some(function (c) { return c.id === saved; }) ? saved : (state.cars[0] ? state.cars[0].id : '');
  }
}

/* ---------------------------------------------------------------------
 * ข้อมูลรถปัจจุบัน
 * ------------------------------------------------------------------- */
function curCar() { return state.cars.find(function (c) { return c.id === state.carId; }); }
function byDateDesc(a, b) {
  return String(b.date || '').localeCompare(String(a.date || '')) || (Number(b.odo) || 0) - (Number(a.odo) || 0);
}
function carLogs(id) {
  const cid = id || state.carId;
  return state.logs.filter(function (l) { return l.carId === cid; }).sort(byDateDesc);
}

function reminderInfo(item) {
  const c = curCar();
  const last = carLogs().find(function (l) { return l.items && l.items[item.id] === 'R'; });
  if (!last) return { item: item, status: 'unknown', lines: ['บันทึกการเปลี่ยนครั้งล่าสุด เพื่อให้ระบบเตือนครั้งถัดไป'] };
  let status = 'ok';
  const lines = ['ครั้งล่าสุด ' + fmtD(last.date) + ' ที่ ' + num(last.odo) + ' กม.'];
  const bump = function (s) { if (RANK[s] > RANK[status]) status = s; };
  if (Object.keys(item.marks).some(function (k) { return item.marks[k] === 'R'; })) {
    const nk = nextDueKm(item, Number(last.odo) || 0);
    if (nk != null) {
      const rem = nk - (Number(c.odo) || 0);
      lines.push(rem < 0
        ? 'ครบกำหนดที่ ' + num(nk) + ' กม. (เลยมา ' + num(-rem) + ' กม.)'
        : 'ครั้งถัดไป ' + num(nk) + ' กม. (อีก ' + num(rem) + ' กม.)');
      bump(rem < 0 ? 'over' : rem <= NEAR_KM ? 'soon' : 'ok');
    }
  }
  if (item.years) {
    const nd = addYears(last.date, item.years);
    const dd = daysUntil(nd);
    lines.push(dd < 0
      ? 'ครบกำหนดตามเวลา ' + fmtD(nd) + ' (เลยมา ' + num(-dd) + ' วัน)'
      : (item.marks && Object.keys(item.marks).length ? 'หรือภายใน ' : 'ครั้งถัดไปภายใน ') + fmtD(nd) + ' (อีก ' + num(dd) + ' วัน)');
    bump(dd < 0 ? 'over' : dd <= NEAR_DAYS ? 'soon' : 'ok');
  }
  return { item: item, status: status, lines: lines };
}

function nextRoundInfo() {
  const c = curCar();
  const odo = Number(c.odo) || 0;
  const done = carLogs().filter(function (l) { return l.type === 'round' && Number(l.round) > 0; })
    .map(function (l) { return Number(l.round); });
  const last = done.length ? Math.max.apply(null, done) : 0;
  const next = last ? nextRoundAfter(last) : nextRoundAtOrAfter(odo);
  const rem = next - odo;
  const tasks = { R: [], C: [], I: [] };
  SCHEDULE.forEach(function (it) {
    const m = it.marks[colOf(next)];
    if (m) tasks[m].push(it.name);
  });
  return { last: last, next: next, rem: rem, status: rem < 0 ? 'over' : rem <= NEAR_KM ? 'soon' : 'ok', tasks: tasks };
}

function renewStatus(kind) {
  const list = state.renewals.filter(function (r) { return r.carId === state.carId && r.kind === kind; })
    .sort(function (a, b) { return String(b.expiry || '').localeCompare(String(a.expiry || '')); });
  const latest = list[0];
  if (!latest) return { list: list, latest: null, status: 'unknown', days: null };
  const days = daysUntil(latest.expiry);
  return { list: list, latest: latest, days: days, status: days < 0 ? 'over' : days <= NEAR_DAYS ? 'soon' : 'ok' };
}

/* ---------------------------------------------------------------------
 * หน้าจอ
 * ------------------------------------------------------------------- */
function emptyView() {
  return '<div class="empty"><p>ยังไม่มีรถในสมุด</p><button class="btn primary" data-act="add-car">เพิ่มรถคันแรก</button></div>';
}

function coverHtml(c) {
  const digits = String(Math.max(0, Math.round(Number(c.odo) || 0))).padStart(6, '0').split('');
  return '<div class="cover"><div class="cover-top"><span>สมุดบันทึกการดูแลรถ</span>' +
    '<button class="btn small ghost" data-act="edit-car" data-id="' + esc(c.id) + '">แก้ไข</button></div>' +
    '<h2>' + esc(c.name) + '</h2>' +
    (c.plate ? '<div class="plate">' + esc(c.plate) + '</div>' : '') +
    (c.model ? '<div class="cover-model">' + esc(c.model) + '</div>' : '') +
    '<div class="odo-row"><div class="odo-cells" role="img" aria-label="เลขไมล์ ' + num(c.odo) + ' กิโลเมตร">' +
    digits.map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div><span class="odo-unit">กม.</span></div>' +
    '<button class="btn small ghost" data-act="odo">อัปเดตเลขไมล์</button></div>';
}

function viewHome() {
  const c = curCar();
  const nr = nextRoundInfo();
  const taskHtml = ['R', 'C', 'I'].map(function (t) {
    if (!nr.tasks[t].length) return '';
    return '<li><b>' + ACTION_LABEL[t] + ':</b> ' + nr.tasks[t].map(esc).join(', ') + '</li>';
  }).join('');
  const remHtml = REMIND_IDS.map(function (id) {
    const r = reminderInfo(ITEM[id]);
    return '<div class="rem"><div class="rem-h"><span>' + esc(r.item.name) + '</span>' + badge(r.status) + '</div>' +
      r.lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>';
  }).join('');
  const renewHtml = KINDS.map(function (k) {
    const s = renewStatus(k.id);
    const txt = s.latest ? 'หมด ' + fmtD(s.latest.expiry) + (s.days < 0 ? ' (เลยมา ' + num(-s.days) + ' วัน)' : ' (อีก ' + num(s.days) + ' วัน)') : 'ยังไม่มีบันทึก';
    return '<div class="rem"><div class="rem-h"><span>' + k.name + '</span>' + badge(s.status) + '</div><p>' + txt + '</p></div>';
  }).join('');
  const recent = carLogs().slice(0, 3).map(logCard).join('') || '<p class="muted">ยังไม่มีบันทึก กดปุ่ม ＋ เพื่อเริ่มบันทึก</p>';
  return '' +
    coverHtml(c) +

    '<div class="card"><div class="card-h"><h3>เช็กระยะครั้งถัดไป</h3>' + badge(nr.status) + '</div>' +
    '<div><b>' + num(nr.next) + ' กม.</b> ' + (nr.rem < 0 ? '<span class="muted">(เลยมา ' + num(-nr.rem) + ' กม.)</span>' : '<span class="muted">(อีก ' + num(nr.rem) + ' กม.)</span>') + '</div>' +
    (nr.last ? '' : '<p class="muted" style="margin:4px 0 0;font-size:14px">ยังไม่เคยบันทึกเช็กตามระยะ ระบบคำนวณจากเลขไมล์ปัจจุบัน</p>') +
    '<details><summary>ดูรายการที่ต้องทำ</summary><ul class="tasklist">' + taskHtml + '</ul>' +
    '<button class="btn small" data-act="round" data-km="' + nr.next + '">บันทึกเช็กระยะนี้</button></details></div>' +

    '<div class="card"><h3>รอบเปลี่ยนที่ต้องจำ</h3>' + remHtml + '</div>' +
    '<div class="card"><h3>ภาษี / พ.ร.บ. / ประกัน</h3>' + renewHtml + '</div>' +
    '<h3 style="margin:16px 0 8px">บันทึกล่าสุด</h3>' + recent;
}

function logCard(l) {
  const changed = Object.keys(l.items || {}).filter(function (k) { return l.items[k] === 'R' && ITEM[k]; })
    .map(function (k) { return ITEM[k].name; });
  const rows = [];
  if (l.parts) rows.push(['อะไหล่', l.parts]);
  if (changed.length) rows.push(['เปลี่ยน', changed.join(', ')]);
  if (l.symptom) rows.push(['ปัญหา', l.symptom]);
  if (l.shop || l.phone) rows.push(['ร้าน/ศูนย์', [l.shop, l.phone].filter(Boolean).join(' · ')]);
  if (l.mechanic) rows.push(['ช่าง', l.mechanic]);
  if (l.jobNo) rows.push(['ใบสั่งซ่อม', l.jobNo]);
  if (l.note) rows.push(['หมายเหตุ', l.note]);
  const nr = (l.receipts || []).length;
  return '<div class="card log t-' + esc(l.type) + '">' +
    '<div class="log-h"><b>' + esc(l.title) + '</b><span class="when">' + fmtD(l.date) + '</span></div>' +
    '<div class="muted" style="font-size:14px">' + esc(TYPE_LABEL[l.type] || l.type) + ' · ' + num(l.odo) + ' กม.' +
    (Number(l.cost) > 0 ? ' · ' + num(l.cost) + ' บาท' : '') + '</div>' +
    (rows.length ? '<dl>' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>' : '') +
    '<div class="acts"><button class="btn small" data-act="edit-log" data-id="' + esc(l.id) + '">แก้ไข</button>' +
    (nr ? '<button class="btn small" data-act="receipts" data-id="' + esc(l.id) + '">ใบเสร็จ (' + nr + ')</button>' : '') +
    '<button class="btn small danger" data-act="del-log" data-id="' + esc(l.id) + '">ลบ</button></div></div>';
}

function viewHistory() {
  const filters = [['all', 'ทั้งหมด'], ['round', 'เช็กตามระยะ'], ['part', 'เปลี่ยนอะไหล่'], ['repair', 'ซ่อม'], ['symptom', 'อาการ/ปัญหา'], ['other', 'อื่นๆ']];
  const chips = '<div class="chips">' + filters.map(function (f) {
    return '<button class="chip' + (state.filter === f[0] ? ' on' : '') + '" data-act="filter" data-f="' + f[0] + '">' + f[1] + '</button>';
  }).join('') + '</div>';
  const list = carLogs().filter(function (l) { return state.filter === 'all' || l.type === state.filter; });
  return chips + (list.map(logCard).join('') || '<div class="empty">ไม่มีบันทึกในหมวดนี้</div>');
}

function yearOf(km) { return Math.ceil(km / 12000); }

function changedNames(l) {
  return Object.keys(l.items || {}).filter(function (k) { return l.items[k] === 'R' && ITEM[k]; })
    .map(function (k) { return ITEM[k].name; }).join(', ');
}

function bookData() {
  const c = curCar();
  const odo = Number(c.odo) || 0;
  if (state.bookPage == null) state.bookPage = Math.floor(idxOfOdo(odo) / 7);
  const page = Math.max(0, state.bookPage);
  const kms = [];
  for (let i = page * 7; i < page * 7 + 7; i++) kms.push(roundKm(i));
  const byRound = {};
  carLogs().forEach(function (l) {
    if (l.type === 'round' && Number(l.round) > 0 && !byRound[Number(l.round)]) byRound[Number(l.round)] = l;
  });
  return { page: page, kms: kms, byRound: byRound };
}

function bookTop(page) {
  const c = curCar();
  return '<div class="seg">' + [['record', 'สมุดตรวจเช็ก'], ['plan', 'ตารางบำรุงรักษา']].map(function (v) {
    return '<button class="' + (state.bookView === v[0] ? 'on' : '') + '" data-act="book-view" data-v="' + v[0] + '">' + v[1] + '</button>';
  }).join('') + '</div>' +
    '<div class="book-nav"><button class="btn small" data-act="book-prev"' + (page <= 0 ? ' disabled' : '') + '>◀ ก่อนหน้า</button>' +
    '<b>' + esc(c.name) + '</b><button class="btn small" data-act="book-next">ถัดไป ▶</button></div>';
}

function bookRecord(d) {
  const years = [];
  d.kms.forEach(function (km) {
    const y = yearOf(km);
    const last = years[years.length - 1];
    if (last && last.y === y) last.n++; else years.push({ y: y, n: 1 });
  });
  const head1 = '<tr><th class="lab">รายการตรวจเช็กรถตามกำหนด</th>' + years.map(function (g) {
    return '<th colspan="' + g.n + '">ปีที่ ' + g.y + '</th>';
  }).join('') + '</tr>';
  const head2 = '<tr><th class="lab">ระยะการบำรุงรักษา</th>' + d.kms.map(function (km) {
    return '<th class="km' + (d.byRound[km] ? ' has' : '') + '" data-act="round" data-km="' + km + '">' + num(km) + ' กม.</th>';
  }).join('') + '</tr>';
  function row(label, fn, cls) {
    return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th class="lab">' + label + '</th>' + d.kms.map(function (km) {
      const lg = d.byRound[km];
      const v = lg ? fn(lg) : '';
      return '<td class="hw" data-act="round" data-km="' + km + '">' + (v ? '<span class="pen">' + esc(v) + '</span>' : '') + '</td>';
    }).join('') + '</tr>';
  }
  const body =
    row('ระยะทางที่ใช้งานของรถ (กม.)', function (l) { return num(l.odo); }) +
    row('วันที่รับบริการ', function (l) { return fmtD(l.date); }) +
    row('เลขที่ใบสั่งซ่อม', function (l) { return l.jobNo || ''; }) +
    row('ชื่อศูนย์บริการ', function (l) { return l.shop || ''; }) +
    row('เลขโทรศัพท์', function (l) { return l.phone || ''; }) +
    row('1. ปัญหาของรถ', function (l) { return l.symptom || ''; }, 'tall') +
    row('2. รายการอะไหล่สำคัญที่เปลี่ยน', function (l) { return l.parts || changedNames(l); }, 'tall') +
    row('ชื่อช่างผู้ให้บริการ', function (l) { return l.mechanic || ''; });
  return '<div class="bpage"><div class="bp-scroll"><table class="bk"><thead>' + head1 + head2 + '</thead><tbody>' + body + '</tbody></table></div>' +
    '<div class="bp-note"><b>หมายเหตุ :</b> รายการตรวจเช็กของแต่ละช่วงระยะทางให้ดูที่ตารางบำรุงรักษา แตะช่องใดก็ได้ในคอลัมน์ เพื่อบันทึกหรือแก้ไขของระยะนั้น</div>' +
    '<div class="bp-no">หน้า ' + (d.page + 1) + '</div></div>';
}

function bookPlan(d) {
  const head1 = '<tr><th class="lab" rowspan="2">รายการ</th><th rowspan="2">ก่อนขี่</th><th colspan="7">ระยะทางที่อ่านได้บนเรือนไมล์ (กม.)</th>' +
    '<th rowspan="2">ประจำปี</th><th rowspan="2">เปลี่ยนตามเวลา</th></tr>';
  const head2 = '<tr>' + d.kms.map(function (km) {
    return '<th class="km' + (d.byRound[km] ? ' has' : '') + '" data-act="round" data-km="' + km + '">' + num(km) + '</th>';
  }).join('') + '</tr>';
  const rows = SCHEDULE.map(function (it) {
    const cells = d.kms.map(function (km) {
      const m = it.marks[colOf(km)];
      const lg = d.byRound[km];
      const done = lg && lg.items ? lg.items[it.id] : '';
      if (done) return '<td><span class="ring">' + done + '</span></td>';
      if (m) return '<td><span class="pl' + (lg ? ' skip' : '') + '">' + m + '</span></td>';
      return '<td></td>';
    }).join('');
    return '<tr><th class="lab">' + esc(it.name) + '</th><td>' + (it.pre ? '<span class="pl">I</span>' : '') + '</td>' + cells +
      '<td>' + (it.annual ? '<span class="pl">' + it.annual + '</span>' : '') + '</td><td>' + (it.years ? it.years + ' ปี' : '') + '</td></tr>';
  }).join('');
  return '<div class="bpage"><div class="bp-scroll"><table class="bk plan"><thead>' + head1 + head2 + '</thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="bp-note"><b>I</b> : ตรวจเช็ก ทำความสะอาด ปรับตั้ง หล่อลื่น หรือเปลี่ยนใหม่ถ้าจำเป็น &nbsp; <b>C</b> : ทำความสะอาด &nbsp; <b>R</b> : เปลี่ยน<br>' +
    'ตัวอักษรในวงกลมสีน้ำเงิน = ทำแล้ว · เกิน 36,000 กม. วนซ้ำตามช่วงเดิม · ตารางของรถแต่ละรุ่นอาจแตกต่างกัน ให้ดูในคู่มือผู้ใช้</div>' +
    '<div class="bp-no">หน้า ' + (d.page + 1) + '</div></div>';
}

function viewBook() {
  const d = bookData();
  return bookTop(d.page) + (state.bookView === 'plan' ? bookPlan(d) : bookRecord(d));
}

function expenseRows() {
  const ids = state.expScope === 'all' ? state.cars.map(function (c) { return c.id; }) : [state.carId];
  const rows = [];
  state.logs.forEach(function (l) {
    if (ids.indexOf(l.carId) >= 0 && Number(l.cost) > 0 && String(l.date || '').indexOf(state.expYear) === 0) {
      rows.push({ month: Number(String(l.date).slice(5, 7)) - 1, cat: l.type, amount: Number(l.cost) });
    }
  });
  state.renewals.forEach(function (r) {
    const d = r.renewDate || r.expiry || '';
    if (ids.indexOf(r.carId) >= 0 && Number(r.cost) > 0 && String(d).indexOf(state.expYear) === 0) {
      rows.push({ month: Number(String(d).slice(5, 7)) - 1, cat: 'renew', amount: Number(r.cost) });
    }
  });
  return rows;
}

function viewExpense() {
  const years = {};
  years[String(new Date().getFullYear())] = 1;
  state.logs.forEach(function (l) { if (l.date) years[String(l.date).slice(0, 4)] = 1; });
  state.renewals.forEach(function (r) { const d = r.renewDate || r.expiry; if (d) years[String(d).slice(0, 4)] = 1; });
  const yl = Object.keys(years).sort().reverse();
  const rows = expenseRows();
  const months = new Array(12).fill(0);
  const cats = {};
  let total = 0;
  rows.forEach(function (r) {
    if (r.month >= 0 && r.month < 12) months[r.month] += r.amount;
    cats[r.cat] = (cats[r.cat] || 0) + r.amount;
    total += r.amount;
  });
  const max = Math.max.apply(null, months.concat([1]));
  const bars = months.map(function (v) {
    return '<div class="bar' + (v ? '' : ' zero') + '" style="height:' + (v ? Math.max(3, Math.round(v / max * 100)) : 2) + '%">' + (v ? '<span class="bar-v">' + num(v) + '</span>' : '') + '</div>';
  }).join('');
  const catHtml = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).map(function (k) {
    return '<div class="cat"><div class="cat-h"><span>' + esc(TYPE_LABEL[k] || k) + '</span><b>' + num(cats[k]) + ' บาท</b></div>' +
      '<div class="cat-b"><i style="width:' + Math.round(cats[k] / total * 100) + '%"></i></div></div>';
  }).join('');
  return '<div class="row" style="margin-bottom:10px"><select data-change="exp-year" aria-label="ปี">' + yl.map(function (y) {
    return '<option value="' + y + '"' + (y === state.expYear ? ' selected' : '') + '>ปี ' + (Number(y) + 543) + '</option>';
  }).join('') + '</select><select data-change="exp-scope" aria-label="ขอบเขต"><option value="car"' + (state.expScope === 'car' ? ' selected' : '') + '>คันนี้</option><option value="all"' + (state.expScope === 'all' ? ' selected' : '') + '>ทุกคัน</option></select></div>' +
    '<div class="card"><div class="muted">รวมทั้งปี</div><div class="total">' + num(total) + ' <small>บาท</small></div></div>' +
    '<div class="card"><h3>รายเดือน (บาท)</h3><div class="bars" style="margin-top:22px">' + bars + '</div><div class="bar-l">' + MONTHS.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div></div>' +
    '<div class="card"><h3>แยกตามประเภท</h3>' + (catHtml || '<p class="muted">ยังไม่มีค่าใช้จ่ายในปีนี้ ใส่ราคาตอนบันทึกได้เลย</p>') + '</div>';
}

function viewRenew() {
  return KINDS.map(function (k) {
    const s = renewStatus(k.id);
    const hist = s.list.slice(0, 5).map(function (r) {
      return '<div class="rem"><div class="rem-h"><span>หมด ' + fmtD(r.expiry) + '</span><button class="btn small danger" data-act="del-renew" data-id="' + esc(r.id) + '">ลบ</button></div>' +
        '<p>ต่อเมื่อ ' + fmtD(r.renewDate) + (Number(r.cost) > 0 ? ' · ' + num(r.cost) + ' บาท' : '') + (r.note ? ' · ' + esc(r.note) : '') + '</p></div>';
    }).join('');
    const now = s.latest ? 'หมดอายุ ' + fmtD(s.latest.expiry) + (s.days < 0 ? ' (เลยมา ' + num(-s.days) + ' วัน)' : ' (อีก ' + num(s.days) + ' วัน)') : 'ยังไม่มีบันทึก';
    return '<div class="card"><div class="card-h"><h3>' + k.name + '</h3>' + badge(s.status) + '</div><p style="margin:0 0 8px">' + now + '</p>' +
      '<button class="btn small primary" data-act="add-renew" data-kind="' + k.id + '">บันทึกการต่ออายุ</button>' + (hist ? '<div style="margin-top:10px">' + hist + '</div>' : '') + '</div>';
  }).join('');
}

const VIEWS = { home: viewHome, book: viewBook, history: viewHistory, expense: viewExpense, renew: viewRenew };

function render() {
  const sel = $('#carSel');
  sel.innerHTML = state.cars.map(function (c) {
    return '<option value="' + esc(c.id) + '"' + (c.id === state.carId ? ' selected' : '') + '>' + esc(c.name) + (c.plate ? ' · ' + esc(c.plate) : '') + '</option>';
  }).join('');
  $$('.tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === state.tab); });
  const c = curCar();
  $('#view').innerHTML = c ? VIEWS[state.tab]() : emptyView();
  $('.fab').classList.toggle('hidden', !c);
}

/* ---------------------------------------------------------------------
 * Modal
 * ------------------------------------------------------------------- */
function openModal(title, html) {
  const m = $('#modal');
  m.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-h"><h2>' + esc(title) +
    '</h2><button class="icon" data-act="close" aria-label="ปิด">✕</button></div><div class="sheet-b">' + html + '</div></div>';
  m.classList.remove('hidden');
  document.body.classList.add('noscroll');
  return $('.sheet-b', m);
}
function closeModal() {
  const m = $('#modal');
  m.classList.add('hidden');
  m.innerHTML = '';
  document.body.classList.remove('noscroll');
}
function setBusy(btn, on, txt) {
  if (!btn) return;
  if (on) { btn.dataset.t = btn.textContent; btn.textContent = txt || 'กำลังบันทึก…'; btn.disabled = true; }
  else { btn.textContent = btn.dataset.t || btn.textContent; btn.disabled = false; }
}

/* ---------------------------------------------------------------------
 * ฟอร์ม: รถ
 * ------------------------------------------------------------------- */
function openCarForm(car) {
  const c = car || { name: '', plate: '', model: '', odo: '', note: '' };
  const body = openModal(car ? 'แก้ไขข้อมูลรถ' : 'เพิ่มรถ',
    '<form id="carForm">' +
    '<label class="field"><span>ชื่อเรียก</span><input name="name" value="' + esc(c.name) + '" required placeholder="เช่น Honda Click160"></label>' +
    '<div class="grid2"><label class="field"><span>ทะเบียน</span><input name="plate" value="' + esc(c.plate) + '"></label>' +
    '<label class="field"><span>รุ่น/ปี</span><input name="model" value="' + esc(c.model) + '"></label></div>' +
    '<label class="field"><span>เลขไมล์ปัจจุบัน (กม.)</span><input name="odo" type="number" inputmode="numeric" min="0" value="' + esc(c.odo) + '"></label>' +
    '<label class="field"><span>หมายเหตุ</span><textarea name="note">' + esc(c.note) + '</textarea></label>' +
    '<button class="btn primary" type="submit" style="width:100%">บันทึก</button></form>');
  $('#carForm', body).addEventListener('submit', async function (e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = $('button[type=submit]', e.target);
    setBusy(btn, true);
    try {
      const o = Object.assign({}, car || {}, { name: f.get('name').trim(), plate: f.get('plate').trim(), model: f.get('model').trim(), odo: Number(f.get('odo')) || 0, note: f.get('note').trim() });
      const d = await api('saveCar', { car: o });
      const i = state.cars.findIndex(function (x) { return x.id === d.car.id; });
      if (i >= 0) state.cars[i] = d.car; else state.cars.push(d.car);
      state.carId = d.car.id;
      store.set('carbook.car', state.carId);
      closeModal();
      render();
      toast('บันทึกแล้ว');
    } catch (err) { toast(errText(err)); setBusy(btn, false); }
  });
}

function openOdoForm() {
  const c = curCar();
  const body = openModal('อัปเดตเลขไมล์',
    '<form id="odoForm"><label class="field"><span>เลขไมล์ปัจจุบัน (กม.)</span><input name="odo" type="number" inputmode="numeric" min="0" value="' + esc(c.odo) + '" required></label>' +
    '<button class="btn primary" type="submit" style="width:100%">บันทึก</button></form>');
  $('#odoForm', body).addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target);
    setBusy(btn, true);
    try {
      const d = await api('saveCar', { car: Object.assign({}, c, { odo: Number(new FormData(e.target).get('odo')) || 0 }) });
      state.cars[state.cars.findIndex(function (x) { return x.id === c.id; })] = d.car;
      closeModal();
      render();
      toast('อัปเดตเลขไมล์แล้ว');
    } catch (err) { toast(errText(err)); setBusy(btn, false); }
  });
}

/* ---------------------------------------------------------------------
 * ฟอร์ม: บันทึก (log)
 * ------------------------------------------------------------------- */
function compressImage(file) {
  return new Promise(function (resolve, reject) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      const max = 1400;
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * s);
      cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      resolve(cv.toDataURL('image/jpeg', 0.72).split(',')[1]);
    };
    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('อ่านรูปไม่ได้')); };
    img.src = url;
  });
}

function openLogForm(src) {
  const c = curCar();
  const l = Object.assign({ date: todayStr(), odo: c.odo || '', type: 'part', round: '', title: '', parts: '', symptom: '', shop: '', phone: '', mechanic: '', jobNo: '', cost: '', receipts: [], items: {}, note: '' }, src || {});
  const isEdit = !!l.id;
  const typeOpts = ['round', 'part', 'repair', 'symptom', 'other'].map(function (t) {
    return '<option value="' + t + '"' + (l.type === t ? ' selected' : '') + '>' + TYPE_LABEL[t] + '</option>';
  }).join('');
  const rk = [];
  for (let i = 0; i <= idxOfOdo(Number(c.odo) || 0) + 3; i++) rk.push(roundKm(i));
  if (Number(l.round) && rk.indexOf(Number(l.round)) < 0) rk.push(Number(l.round));
  rk.sort(function (a, b) { return a - b; });
  const roundOpts = '<option value="">— เลือกระยะ —</option>' + rk.map(function (k) {
    return '<option value="' + k + '"' + (Number(l.round) === k ? ' selected' : '') + '>' + num(k) + ' กม.</option>';
  }).join('');
  const checklist = SCHEDULE.map(function (it) {
    return '<label class="ck"><span>' + esc(it.name) + '</span><select name="it_' + it.id + '">' +
      ['', 'I', 'R', 'C'].map(function (v) { return '<option value="' + v + '"' + ((l.items[it.id] || '') === v ? ' selected' : '') + '>' + ACTION_LABEL[v] + '</option>'; }).join('') + '</select></label>';
  }).join('');
  const keep = (l.receipts || []).slice();

  const body = openModal(isEdit ? 'แก้ไขบันทึก' : 'เพิ่มบันทึก',
    '<form id="logForm">' +
    '<div class="grid2"><label class="field"><span>วันที่</span><input name="date" type="date" value="' + esc(l.date) + '" required></label>' +
    '<label class="field"><span>เลขไมล์ (กม.)</span><input name="odo" type="number" inputmode="numeric" min="0" value="' + esc(l.odo) + '" required></label></div>' +
    '<label class="field"><span>ประเภท</span><select name="type">' + typeOpts + '</select></label>' +
    '<label class="field" id="roundField"><span>เช็กตามระยะ</span><select name="round">' + roundOpts + '</select></label>' +
    '<label class="field"><span>หัวข้อ</span><input name="title" value="' + esc(l.title) + '" required placeholder="เช่น เปลี่ยนน้ำมันเครื่อง"></label>' +
    '<label class="field"><span>อะไหล่ที่เปลี่ยน</span><textarea name="parts" placeholder="เช่น น้ำมันเครื่อง 0.8 ลิตร, หัวเทียน">' + esc(l.parts) + '</textarea></label>' +
    '<label class="field"><span>ปัญหา/อาการของรถ</span><textarea name="symptom">' + esc(l.symptom) + '</textarea></label>' +
    '<div class="grid2"><label class="field"><span>ร้าน/ศูนย์บริการ</span><input name="shop" value="' + esc(l.shop) + '"></label>' +
    '<label class="field"><span>เบอร์โทรศัพท์</span><input name="phone" type="tel" value="' + esc(l.phone) + '"></label></div>' +
    '<div class="grid2"><label class="field"><span>ช่าง</span><input name="mechanic" value="' + esc(l.mechanic) + '"></label>' +
    '<label class="field"><span>เลขที่ใบสั่งซ่อม</span><input name="jobNo" value="' + esc(l.jobNo) + '"></label></div>' +
    '<div class="grid2"><label class="field"><span>ค่าใช้จ่าย (บาท)</span><input name="cost" type="number" inputmode="decimal" min="0" value="' + esc(l.cost) + '"></label>' +
    '<label class="field"><span>หมายเหตุ</span><input name="note" value="' + esc(l.note) + '"></label></div>' +
    '<details id="ckBox"' + (Object.keys(l.items).length ? ' open' : '') + '><summary>รายการที่ทำตามตาราง (ติ๊กเพื่อให้ระบบเตือนรอบถัดไป)</summary><div class="ck-list">' + checklist + '</div></details>' +
    '<div class="field" style="margin-top:12px"><span>รูปใบเสร็จ</span><input id="files" type="file" accept="image/*" multiple><div class="thumbs" id="keepList"></div></div>' +
    '<button class="btn primary" type="submit" style="width:100%;margin-top:8px">บันทึก</button></form>');

  const form = $('#logForm', body);
  const typeSel = form.elements.type;
  const roundSel = form.elements.round;
  const showRound = function () { $('#roundField', body).classList.toggle('hidden', typeSel.value !== 'round'); };
  showRound();
  typeSel.addEventListener('change', showRound);
  roundSel.addEventListener('change', function () {
    const km = Number(roundSel.value);
    if (!km) return;
    const t = form.elements.title;
    if (!t.value || /^เช็กตามระยะ /.test(t.value)) t.value = 'เช็กตามระยะ ' + num(km) + ' กม.';
    SCHEDULE.forEach(function (it) { form.elements['it_' + it.id].value = it.marks[colOf(km)] || ''; });
    $('#ckBox', body).open = true;
  });

  const drawKeep = function () {
    $('#keepList', body).innerHTML = keep.map(function (id, i) {
      return '<span class="chip">ใบเสร็จ ' + (i + 1) + '<button type="button" data-keep="' + i + '" aria-label="ลบรูปนี้">✕</button></span>';
    }).join('');
  };
  drawKeep();
  $('#keepList', body).addEventListener('click', function (e) {
    const i = e.target.dataset.keep;
    if (i != null) { keep.splice(Number(i), 1); drawKeep(); }
  });

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    const f = new FormData(form);
    const btn = $('button[type=submit]', form);
    if (f.get('type') === 'round' && !f.get('round')) { toast('เลือกระยะที่เช็กด้วย'); return; }
    setBusy(btn, true);
    try {
      const receipts = keep.slice();
      const files = Array.prototype.slice.call($('#files', body).files || []);
      for (let i = 0; i < files.length; i++) {
        btn.textContent = 'กำลังอัปโหลดรูป ' + (i + 1) + '/' + files.length + '…';
        const data = await compressImage(files[i]);
        const up = await api('uploadReceipt', { name: 'receipt_' + f.get('date') + '_' + (i + 1) + '.jpg', mime: 'image/jpeg', data: data });
        receipts.push(up.fileId);
      }
      btn.textContent = 'กำลังบันทึก…';
      const items = {};
      SCHEDULE.forEach(function (it) { const v = f.get('it_' + it.id); if (v) items[it.id] = v; });
      const o = Object.assign({}, src && src.id ? src : {}, {
        carId: state.carId, date: f.get('date'), odo: Number(f.get('odo')) || 0, type: f.get('type'),
        round: f.get('type') === 'round' ? Number(f.get('round')) : '',
        title: f.get('title').trim(), parts: f.get('parts').trim(), symptom: f.get('symptom').trim(),
        shop: f.get('shop').trim(), phone: f.get('phone').trim(), mechanic: f.get('mechanic').trim(), jobNo: f.get('jobNo').trim(),
        cost: f.get('cost') === '' ? '' : Number(f.get('cost')), note: f.get('note').trim(), receipts: receipts, items: items
      });
      const d = await api('saveLog', { log: o });
      const i = state.logs.findIndex(function (x) { return x.id === d.log.id; });
      if (i >= 0) state.logs[i] = d.log; else state.logs.push(d.log);
      if (d.car) { const ci = state.cars.findIndex(function (x) { return x.id === d.car.id; }); if (ci >= 0) state.cars[ci] = d.car; }
      closeModal();
      render();
      toast('บันทึกแล้ว');
    } catch (err) { toast(errText(err)); setBusy(btn, false); }
  });
}

/* ---------------------------------------------------------------------
 * ฟอร์ม: ต่ออายุ ภาษี/พ.ร.บ./ประกัน
 * ------------------------------------------------------------------- */
function openRenewForm(kind) {
  const k = KINDS.find(function (x) { return x.id === kind; });
  const body = openModal('ต่อ' + k.name,
    '<form id="rnForm"><div class="grid2"><label class="field"><span>วันที่ต่อ</span><input name="renewDate" type="date" value="' + todayStr() + '" required></label>' +
    '<label class="field"><span>วันหมดอายุใหม่</span><input name="expiry" type="date" required></label></div>' +
    '<label class="field"><span>ค่าใช้จ่าย (บาท)</span><input name="cost" type="number" inputmode="decimal" min="0"></label>' +
    '<label class="field"><span>หมายเหตุ</span><input name="note" placeholder="เช่น บริษัทประกัน เลขที่กรมธรรม์"></label>' +
    '<button class="btn primary" type="submit" style="width:100%">บันทึก</button></form>');
  $('#rnForm', body).addEventListener('submit', async function (e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = $('button[type=submit]', e.target);
    setBusy(btn, true);
    try {
      const d = await api('saveRenewal', { renewal: { carId: state.carId, kind: kind, renewDate: f.get('renewDate'), expiry: f.get('expiry'), cost: f.get('cost') === '' ? '' : Number(f.get('cost')), note: f.get('note').trim() } });
      state.renewals.push(d.renewal);
      closeModal();
      render();
      toast('บันทึกแล้ว');
    } catch (err) { toast(errText(err)); setBusy(btn, false); }
  });
}

/* ---------------------------------------------------------------------
 * ใบเสร็จ / ตั้งค่า
 * ------------------------------------------------------------------- */
const imgCache = {};
async function showReceipts(logId) {
  const l = state.logs.find(function (x) { return x.id === logId; });
  const body = openModal('ใบเสร็จ', '<div id="rcBox"><p class="muted">กำลังโหลดรูป…</p></div>');
  const box = $('#rcBox', body);
  try {
    let html = '';
    for (let i = 0; i < l.receipts.length; i++) {
      const id = l.receipts[i];
      if (!imgCache[id]) imgCache[id] = (await api('image', { fileId: id })).dataUrl;
      html += '<img class="receipt-img" alt="ใบเสร็จ ' + (i + 1) + '" src="' + imgCache[id] + '">';
    }
    box.innerHTML = html || '<p class="muted">ไม่มีรูป</p>';
  } catch (err) { box.innerHTML = '<p class="err">' + esc(errText(err)) + '</p>'; }
}

function openSettings() {
  const cars = state.cars.map(function (c) {
    return '<div class="rem"><div class="rem-h"><span>' + esc(c.name) + '</span><span class="row" style="flex:0 0 auto"><button class="btn small" data-act="edit-car" data-id="' + esc(c.id) + '">แก้ไข</button>' +
      '<button class="btn small danger" data-act="del-car" data-id="' + esc(c.id) + '">ลบ</button></span></div></div>';
  }).join('');
  const body = openModal('ตั้งค่า',
    '<div class="card"><h3>รถทั้งหมด</h3>' + cars + '<button class="btn small primary" data-act="add-car" style="margin-top:8px">เพิ่มรถ</button></div>' +
    '<form id="pinForm" class="card"><h3>เปลี่ยน PIN</h3><label class="field"><span>PIN ใหม่ (ตัวเลข 4-8 หลัก)</span><input name="newPin" type="password" inputmode="numeric" pattern="\\d{4,8}" maxlength="8" required></label>' +
    '<button class="btn" type="submit">เปลี่ยน PIN</button></form>' +
    '<button class="btn danger" data-act="logout" style="width:100%">ออกจากระบบ</button>');
  $('#pinForm', body).addEventListener('submit', async function (e) {
    e.preventDefault();
    const np = new FormData(e.target).get('newPin');
    const btn = $('button[type=submit]', e.target);
    setBusy(btn, true);
    try {
      await api('changePin', { newPin: np });
      state.pin = np;
      if (store.get('carbook.pin')) store.set('carbook.pin', np);
      closeModal();
      toast('เปลี่ยน PIN แล้ว');
    } catch (err) { toast(errText(err)); setBusy(btn, false); }
  });
}

/* ---------------------------------------------------------------------
 * ปุ่มต่างๆ (event delegation)
 * ------------------------------------------------------------------- */
const ACT = {
  tab: function (d) { state.tab = d.tab; render(); window.scrollTo(0, 0); },
  close: closeModal,
  reload: async function () {
    try { await loadAll(); render(); toast('โหลดข้อมูลใหม่แล้ว'); } catch (e) { toast(errText(e)); }
  },
  settings: openSettings,
  'add-log': function () { openLogForm(); },
  'edit-log': function (d) { openLogForm(state.logs.find(function (l) { return l.id === d.id; })); },
  'del-log': async function (d) {
    if (!confirm('ลบบันทึกนี้?')) return;
    try {
      await api('deleteLog', { id: d.id });
      state.logs = state.logs.filter(function (l) { return l.id !== d.id; });
      render();
      toast('ลบแล้ว');
    } catch (e) { toast(errText(e)); }
  },
  receipts: function (d) { showReceipts(d.id); },
  round: function (d) {
    const km = Number(d.km);
    const ex = carLogs().find(function (l) { return l.type === 'round' && Number(l.round) === km; });
    if (ex) { openLogForm(ex); return; }
    const items = {};
    SCHEDULE.forEach(function (it) { if (it.marks[colOf(km)]) items[it.id] = it.marks[colOf(km)]; });
    openLogForm({ type: 'round', round: km, title: 'เช็กตามระยะ ' + num(km) + ' กม.', items: items });
  },
  filter: function (d) { state.filter = d.f; render(); },
  'book-view': function (d) { state.bookView = d.v; render(); },
  'book-prev': function () { state.bookPage = Math.max(0, (state.bookPage || 0) - 1); render(); },
  'book-next': function () { state.bookPage = (state.bookPage || 0) + 1; render(); },
  odo: openOdoForm,
  'add-car': function () { openCarForm(); },
  'edit-car': function (d) { openCarForm(state.cars.find(function (c) { return c.id === d.id; })); },
  'del-car': async function (d) {
    const c = state.cars.find(function (x) { return x.id === d.id; });
    if (!confirm('ลบ "' + c.name + '" พร้อมประวัติและใบเสร็จทั้งหมดของคันนี้? กู้คืนไม่ได้')) return;
    try {
      await api('deleteCar', { id: d.id });
      state.cars = state.cars.filter(function (x) { return x.id !== d.id; });
      state.logs = state.logs.filter(function (x) { return x.carId !== d.id; });
      state.renewals = state.renewals.filter(function (x) { return x.carId !== d.id; });
      if (state.carId === d.id) state.carId = state.cars[0] ? state.cars[0].id : '';
      closeModal();
      render();
      toast('ลบแล้ว');
    } catch (e) { toast(errText(e)); }
  },
  'add-renew': function (d) { openRenewForm(d.kind); },
  'del-renew': async function (d) {
    if (!confirm('ลบรายการนี้?')) return;
    try {
      await api('deleteRenewal', { id: d.id });
      state.renewals = state.renewals.filter(function (r) { return r.id !== d.id; });
      render();
    } catch (e) { toast(errText(e)); }
  },
  logout: function () {
    store.del('carbook.pin');
    state.pin = '';
    location.reload();
  }
};

document.addEventListener('click', function (e) {
  if (e.target.id === 'modal') { closeModal(); return; }
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const fn = ACT[t.dataset.act];
  if (fn) { e.preventDefault(); fn(t.dataset, t); }
});

document.addEventListener('change', function (e) {
  const t = e.target.closest('[data-change]');
  if (!t) return;
  if (t.dataset.change === 'car') {
    state.carId = t.value;
    state.bookPage = null;
    store.set('carbook.car', state.carId);
  } else if (t.dataset.change === 'exp-year') {
    state.expYear = t.value;
  } else if (t.dataset.change === 'exp-scope') {
    state.expScope = t.value;
  }
  render();
});

/* ---------------------------------------------------------------------
 * เข้าสู่ระบบ
 * ------------------------------------------------------------------- */
async function enter(pin, remember) {
  state.pin = pin;
  await loadAll();
  if (remember) store.set('carbook.pin', pin); else store.del('carbook.pin');
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  render();
  if (!state.cars.length) openCarForm();
}

function initApp() {
  const err = $('#loginErr');
  if (API_URL.indexOf('PASTE_') === 0) {
    err.textContent = 'ยังไม่ได้ตั้งค่า API_URL ใน app.js';
    return;
  }
  $('#loginForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target);
    err.textContent = '';
    setBusy(btn, true, 'กำลังเข้าสู่ระบบ…');
    try {
      await enter($('#pin').value, $('#remember').checked);
    } catch (ex) {
      err.textContent = errText(ex);
      setBusy(btn, false);
    }
  });
  const saved = store.get('carbook.pin');
  if (saved) {
    $('#remember').checked = true;
    enter(saved, true).catch(function (ex) {
      err.textContent = errText(ex);
      store.del('carbook.pin');
    });
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initApp);
}

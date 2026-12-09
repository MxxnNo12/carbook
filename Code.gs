/**
 * CarBook (สมุดรถ) — Google Apps Script backend
 * ผูกกับ Google Sheet (Extensions > Apps Script) แล้ว Deploy เป็น Web App
 *  - Execute as: Me
 *  - Who has access: Anyone
 * ครั้งแรกให้รันฟังก์ชัน setup() หนึ่งครั้ง
 */

const SHEETS = {
  Cars: ['id', 'name', 'plate', 'model', 'odo', 'note', 'created'],
  Logs: ['id', 'carId', 'date', 'odo', 'type', 'round', 'title', 'parts', 'symptom',
    'shop', 'mechanic', 'jobNo', 'cost', 'receipts', 'items', 'note', 'created'],
  Renewals: ['id', 'carId', 'kind', 'renewDate', 'expiry', 'cost', 'note', 'created']
};
const DATE_FIELDS = ['date', 'renewDate', 'expiry'];
const NUM_FIELDS = ['odo', 'round', 'cost'];
const JSON_FIELDS = ['receipts', 'items'];
const FOLDER_NAME = 'CarBook Receipts';
const MAX_FAILS = 5;
const LOCK_SECONDS = 600;

/* ================= ตั้งค่าครั้งแรก ================= */
function setup() {
  Object.keys(SHEETS).forEach(function (n) { sheet_(n); });
  const props = PropertiesService.getScriptProperties();
  props.setProperty('PIN', '5340'); // รัน setup() ซ้ำ = รีเซ็ต PIN กลับเป็นค่านี้
  folder_();
  const cars = sheet_('Cars');
  if (cars.getLastRow() < 2) {
    saveRow_('Cars', clean_('Cars', { name: 'Honda Click160', odo: 0 }));
    saveRow_('Cars', clean_('Cars', { name: 'Honda Scoopy i', odo: 0 }));
  }
  Logger.log('เสร็จแล้ว ตั้ง PIN เป็น 5340 — เปลี่ยนได้ในหน้าตั้งค่าของเว็บ');
}

/* ================= Web App ================= */
function doGet() {
  return ContentService.createTextOutput('CarBook API OK');
}

// คำสั่งอ่านอย่างเดียว ไม่ต้องรอคิวล็อก จึงตอบเร็วและไม่ติดคิวตอนกำลังบันทึก
const READ_ACTIONS = ['login', 'getAll', 'image'];

function doPost(e) {
  let lock = null;
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    checkPin_(req.pin);
    if (READ_ACTIONS.indexOf(req.action) < 0) {
      lock = LockService.getScriptLock();
      lock.waitLock(20000);
    }
    return json_(route_(req));
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (x) { /* ignore */ } }
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function route_(req) {
  switch (req.action) {
    case 'login':
      return { ok: true };
    case 'getAll':
      return { ok: true, cars: readAll_('Cars'), logs: readAll_('Logs'), renewals: readAll_('Renewals') };
    case 'saveCar': {
      const car = clean_('Cars', req.car || {});
      if (!car.name) throw new Error('ต้องใส่ชื่อรถ');
      saveRow_('Cars', car);
      return { ok: true, car: car };
    }
    case 'deleteCar':
      return deleteCar_(req.id);
    case 'saveLog': {
      const log = clean_('Logs', req.log || {});
      if (!log.carId || !log.date || !log.title) throw new Error('ข้อมูลไม่ครบ');
      saveRow_('Logs', log);
      const car = bumpOdo_(log.carId, log.odo);
      return { ok: true, log: log, car: car };
    }
    case 'deleteLog':
      return deleteLog_(req.id);
    case 'saveRenewal': {
      const r = clean_('Renewals', req.renewal || {});
      if (!r.carId || !r.kind || !r.expiry) throw new Error('ข้อมูลไม่ครบ');
      saveRow_('Renewals', r);
      return { ok: true, renewal: r };
    }
    case 'deleteRenewal':
      deleteRows_('Renewals', function (o) { return o.id === req.id; });
      return { ok: true };
    case 'uploadReceipt':
      return uploadReceipt_(req);
    case 'image':
      return getImage_(req.fileId);
    case 'changePin': {
      const p = String(req.newPin || '');
      if (!/^\d{4,8}$/.test(p)) throw new Error('PIN ต้องเป็นตัวเลข 4-8 หลัก');
      PropertiesService.getScriptProperties().setProperty('PIN', p);
      return { ok: true };
    }
    default:
      throw new Error('ไม่รู้จักคำสั่ง');
  }
}

/* ================= PIN ================= */
function checkPin_(pin) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fails') || 0);
  if (fails >= MAX_FAILS) throw new Error('LOCKED');
  const real = PropertiesService.getScriptProperties().getProperty('PIN');
  if (!real || String(pin) !== real) {
    cache.put('fails', String(fails + 1), LOCK_SECONDS);
    throw new Error('PIN_WRONG');
  }
  cache.remove('fails');
}

/* ================= Sheet helpers ================= */
function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    const heads = SHEETS[name];
    sh.getRange(1, 1, 1, heads.length).setValues([heads]).setFontWeight('bold');
    sh.setFrozenRows(1);
    heads.forEach(function (h, i) {
      if (DATE_FIELDS.indexOf(h) >= 0 || h === 'created') {
        sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
      }
    });
  }
  return sh;
}

function tz_() {
  return Session.getScriptTimeZone();
}

function decode_(h, v) {
  if (v instanceof Date) {
    return DATE_FIELDS.indexOf(h) >= 0 ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd') : v.toISOString();
  }
  if (NUM_FIELDS.indexOf(h) >= 0) return v === '' ? '' : Number(v);
  if (JSON_FIELDS.indexOf(h) >= 0) {
    try { return JSON.parse(v || (h === 'receipts' ? '[]' : '{}')); } catch (x) { return h === 'receipts' ? [] : {}; }
  }
  return v;
}

function readAll_(name) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const heads = SHEETS[name];
  const vals = sh.getRange(2, 1, last - 1, heads.length).getValues();
  return vals.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    const o = {};
    heads.forEach(function (h, i) { o[h] = decode_(h, r[i]); });
    return o;
  });
}

function clean_(name, src) {
  const out = {};
  SHEETS[name].forEach(function (h) {
    let v = src[h];
    if (v === undefined || v === null) v = '';
    if (NUM_FIELDS.indexOf(h) >= 0) {
      v = (v === '' || isNaN(Number(v))) ? '' : Number(v);
    } else if (h === 'receipts') {
      v = Array.isArray(v) ? v.map(String).slice(0, 10) : [];
    } else if (h === 'items') {
      const items = {};
      if (v && typeof v === 'object') {
        Object.keys(v).forEach(function (k) { if (['I', 'R', 'C'].indexOf(v[k]) >= 0) items[String(k)] = v[k]; });
      }
      v = items;
    } else {
      v = String(v).slice(0, 2000);
    }
    out[h] = v;
  });
  if (!out.id) out.id = Utilities.getUuid().slice(0, 8);
  if (!out.created) out.created = new Date().toISOString();
  return out;
}

function rowValues_(name, obj) {
  return SHEETS[name].map(function (h) {
    return JSON_FIELDS.indexOf(h) >= 0 ? JSON.stringify(obj[h]) : obj[h];
  });
}

function saveRow_(name, obj) {
  const sh = sheet_(name);
  const heads = SHEETS[name];
  const last = sh.getLastRow();
  let rowIdx = -1;
  if (last >= 2) {
    const ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === obj.id) { rowIdx = i + 2; break; }
    }
  }
  const vals = rowValues_(name, obj);
  if (rowIdx > 0) {
    sh.getRange(rowIdx, 1, 1, heads.length).setValues([vals]);
  } else {
    sh.appendRow(vals);
  }
}

function deleteRows_(name, predicate) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const heads = SHEETS[name];
  const vals = sh.getRange(2, 1, last - 1, heads.length).getValues();
  const removed = [];
  for (let i = vals.length - 1; i >= 0; i--) {
    const o = {};
    heads.forEach(function (h, j) { o[h] = decode_(h, vals[i][j]); });
    if (o.id !== '' && predicate(o)) {
      removed.push(o);
      sh.deleteRow(i + 2);
    }
  }
  return removed;
}

function bumpOdo_(carId, odo) {
  const cars = readAll_('Cars');
  for (let i = 0; i < cars.length; i++) {
    if (cars[i].id === carId) {
      if (odo !== '' && Number(odo) > Number(cars[i].odo || 0)) {
        cars[i].odo = Number(odo);
        saveRow_('Cars', cars[i]);
      }
      return cars[i];
    }
  }
  return null;
}

function deleteLog_(id) {
  const removed = deleteRows_('Logs', function (o) { return o.id === id; });
  removed.forEach(trashReceipts_);
  return { ok: true };
}

function deleteCar_(id) {
  const logs = deleteRows_('Logs', function (o) { return o.carId === id; });
  logs.forEach(trashReceipts_);
  deleteRows_('Renewals', function (o) { return o.carId === id; });
  deleteRows_('Cars', function (o) { return o.id === id; });
  return { ok: true };
}

/* ================= ใบเสร็จ (Drive) ================= */
function folder_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('FOLDER_ID');
  if (saved) {
    try { return DriveApp.getFolderById(saved); } catch (x) { /* สร้างใหม่ */ }
  }
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  props.setProperty('FOLDER_ID', f.getId());
  return f;
}

function inFolder_(file) {
  const fid = folder_().getId();
  const it = file.getParents();
  while (it.hasNext()) {
    if (it.next().getId() === fid) return true;
  }
  return false;
}

function trashReceipts_(log) {
  (log.receipts || []).forEach(function (fid) {
    try {
      const f = DriveApp.getFileById(fid);
      if (inFolder_(f)) f.setTrashed(true);
    } catch (x) { /* ignore */ }
  });
}

function uploadReceipt_(req) {
  if (!req.data) throw new Error('ไม่มีไฟล์');
  const mime = String(req.mime || 'image/jpeg');
  if (mime.indexOf('image/') !== 0) throw new Error('รองรับเฉพาะรูปภาพ');
  const bytes = Utilities.base64Decode(req.data);
  if (bytes.length > 4 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกินไป');
  const name = (String(req.name || 'receipt').replace(/[^\w.\-ก-๙ ]/g, '_')).slice(0, 80);
  const file = folder_().createFile(Utilities.newBlob(bytes, mime, name));
  return { ok: true, fileId: file.getId() };
}

function getImage_(fileId) {
  const f = DriveApp.getFileById(String(fileId));
  if (!inFolder_(f)) throw new Error('ไม่พบไฟล์');
  const blob = f.getBlob();
  return { ok: true, dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

// ====== «ЗАДАЧИ» — серверная часть (отдельный проект Google Apps Script) ======
// Данные: Google Таблица (создаётся сама), фото: Google Диск. Фронт — PWA (папка tasks-app на GitHub Pages).
// Развёртывание: «Начать развёртывание» → «Веб-приложение» → выполнять от: Я, доступ: Все → скопировать URL (.../exec).
// Первый запуск: выполните функцию setup() — создаст таблицу, шаблон «Осмотр авто» и руководителя.

const APP_NAME = 'Задачи';
const TZ = 'Asia/Almaty';
const NOTIFY_EMAIL = 'N_A_Z_I_K@mail.ru';                 // куда слать письма о замечаниях
const FIRST_MANAGER = { login: 'admin', name: 'Руководитель', pin: '1234', email: NOTIFY_EMAIL };   // смените PIN в приложении!
const TOKEN_DAYS = 30;
const PHOTO_ROOT = APP_NAME + ' — фото';

const SHEETS = {
  Users:     ['login', 'name', 'pin', 'role', 'email', 'active'],
  Tasks:     ['id', 'created', 'createdBy', 'title', 'desc', 'assignee', 'due', 'status', 'items', 'report', 'startedAt', 'doneAt', 'problems', 'folder'],
  Templates: ['id', 'name', 'items']
};

// Шаблон по умолчанию — «Осмотр авто» из прежнего приложения. type: check (ОК/Нет), number, text, photo
const DEFAULT_TEMPLATE = (function () {
  const G = [
    ['Кузов', ['Повреждения кузова', 'Стёкла и зеркала', 'Чистота кузова']],
    ['Свет', ['Фары (ближний/дальний)', 'Габариты и поворотники', 'Стоп-сигналы']],
    ['Колёса', ['Давление и износ шин', 'Диски и гайки', 'Запасное колесо']],
    ['Жидкости', ['Масло', 'Антифриз', 'Омывающая жидкость']],
    ['Салон и комплект', ['Ремни безопасности', 'Огнетушитель', 'Аптечка', 'Знак аварийной остановки', 'Документы на авто']]
  ];
  const items = [];
  G.forEach(g => g[1].forEach(n => items.push({ name: n, type: 'check', group: g[0], required: true })));
  items.push({ name: 'Пробег, км', type: 'number', group: 'Показания', required: true });
  items.push({ name: 'Фото спереди', type: 'photo', group: 'Фотоотчёт', required: true });
  items.push({ name: 'Фото сзади', type: 'photo', group: 'Фотоотчёт', required: true });
  items.push({ name: 'Фото одометра', type: 'photo', group: 'Фотоотчёт', required: true });
  items.push({ name: 'Замечания', type: 'text', group: 'Фотоотчёт', required: false });
  return { name: 'Осмотр авто', items: items };
})();

// ====== ТОЧКИ ВХОДА ======
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, app: APP_NAME })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    out = { ok: true, data: handle_(req) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(r) {
  ensureSeed_();
  if (r.action === 'login') return login_(r);
  const u = auth_(r.token);
  const isM = u.role === 'manager';
  const need = () => { if (!isM) throw new Error('Только для руководителя'); };
  switch (r.action) {
    case 'me':           return pubUser_(u);
    case 'listTasks':    return listTasks_(u);
    case 'getTask':      return getTask_(u, r.id);
    case 'createTask':   need(); return createTask_(u, r);
    case 'setStatus':    return setStatus_(u, r);
    case 'submitReport': return submitReport_(u, r);
    case 'deleteTask':   need(); return deleteTask_(r.id);
    case 'listUsers':    need(); return rows_('Users').map(pubUser_);
    case 'saveUser':     need(); return saveUser_(r);
    case 'listTemplates': return rows_('Templates').map(t => ({ id: t.id, name: t.name, items: JSON.parse(t.items || '[]') }));
    case 'saveTemplate': need(); return saveTemplate_(r);
    case 'deleteTemplate': need(); return deleteTemplate_(r.id);
    case 'changePin':    return changePin_(u, r);
  }
  throw new Error('Неизвестное действие: ' + r.action);
}

// ====== РАЗОВАЯ НАСТРОЙКА ======
function setup() {
  ensureSeed_();
  Logger.log('Таблица: ' + ss_().getUrl());
  Logger.log('Руководитель: логин ' + FIRST_MANAGER.login + ', PIN ' + FIRST_MANAGER.pin + ' — смените его в приложении.');
}

function ensureSeed_() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('SEEDED')) return;
  if (!rows_('Users').length) add_('Users', Object.assign({ role: 'manager', active: true }, FIRST_MANAGER));
  if (!rows_('Templates').length) add_('Templates', { id: uid_(), name: DEFAULT_TEMPLATE.name, items: JSON.stringify(DEFAULT_TEMPLATE.items) });
  p.setProperty('SEEDED', '1');
}

// ====== ХРАНИЛИЩЕ (Google Таблица) ======
function ss_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('SS_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  const ss = SpreadsheetApp.create(APP_NAME + ' — данные');
  p.setProperty('SS_ID', ss.getId());
  return ss;
}
function sheet_(name) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(SHEETS[name]);
    sh.setFrozenRows(1);
    if (name === 'Users') sh.getRange('A:C').setNumberFormat('@');   // логин и PIN — текстом (не терять ведущие нули)
  }
  return sh;
}
function rows_(name) {
  const v = sheet_(name).getDataRange().getValues();
  const h = v[0];
  return v.slice(1).filter(r => r.join('') !== '').map((r, i) => { const o = { _row: i + 2 }; h.forEach((k, j) => o[k] = r[j]); return o; });
}
function add_(name, obj) { sheet_(name).appendRow(SHEETS[name].map(k => obj[k] === undefined ? '' : obj[k])); }
function set_(name, row, obj) {
  const cols = SHEETS[name], sh = sheet_(name);
  const cur = sh.getRange(row, 1, 1, cols.length).getValues()[0];
  sh.getRange(row, 1, 1, cols.length).setValues([cols.map((k, j) => obj[k] !== undefined ? obj[k] : cur[j])]);
}
function del_(name, row) { sheet_(name).deleteRow(row); }
function uid_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }

// ====== ВХОД И ТОКЕНЫ (подпись HMAC, без хранения сессий) ======
function secret_() {
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty('SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('SECRET', s); }
  return s;
}
function sign_(msg) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(msg, secret_())); }
function makeToken_(login) {
  const body = Utilities.base64EncodeWebSafe(login + '|' + (Date.now() + TOKEN_DAYS * 86400000));
  return body + '.' + sign_(body);
}
function auth_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || sign_(parts[0]) !== parts[1]) throw new Error('AUTH');
  const dec = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString().split('|');
  if (Number(dec[1]) < Date.now()) throw new Error('AUTH');
  const u = rows_('Users').find(x => String(x.login) === dec[0]);
  if (!u || u.active === false || String(u.active).toLowerCase() === 'false') throw new Error('AUTH');
  return u;
}
function login_(r) {
  const login = String(r.login || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache(), key = 'F_' + login;
  if (Number(cache.get(key) || 0) >= 5) throw new Error('Слишком много попыток. Подождите 10 минут.');
  const u = rows_('Users').find(x => String(x.login).toLowerCase() === login);
  const ok = u && String(u.active).toLowerCase() !== 'false' && String(u.pin) === String(r.pin || '').trim();
  if (!ok) { cache.put(key, String(Number(cache.get(key) || 0) + 1), 600); throw new Error('Неверный логин или PIN'); }
  cache.remove(key);
  return { token: makeToken_(String(u.login)), user: pubUser_(u) };
}
function pubUser_(u) { return { login: String(u.login), name: u.name, role: u.role, email: u.email || '', active: !(u.active === false || String(u.active).toLowerCase() === 'false') }; }
function changePin_(u, r) {
  const pin = String(r.pin || '').trim();
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN: от 4 до 8 цифр');
  set_('Users', u._row, { pin: pin });
  return true;
}

// ====== ЗАДАЧИ ======
function taskView_(t, users, full) {
  const a = users[String(t.assignee)];
  const o = {
    id: t.id, created: Number(t.created), createdBy: t.createdBy, title: t.title, desc: t.desc,
    assignee: String(t.assignee), assigneeName: a ? a.name : String(t.assignee),
    due: t.due ? Number(t.due) : 0, status: t.status,
    startedAt: t.startedAt ? Number(t.startedAt) : 0, doneAt: t.doneAt ? Number(t.doneAt) : 0, problems: Number(t.problems || 0)
  };
  if (full) {
    o.items = JSON.parse(t.items || '[]');
    o.report = t.report ? JSON.parse(t.report) : null;
    o.folder = t.folder || '';
  }
  return o;
}
function usersMap_() { const m = {}; rows_('Users').forEach(u => m[String(u.login)] = u); return m; }
function listTasks_(u) {
  const um = usersMap_();
  let list = rows_('Tasks');
  if (u.role !== 'manager') list = list.filter(t => String(t.assignee) === String(u.login));
  list.sort((a, b) => Number(b.created) - Number(a.created));
  return list.slice(0, 300).map(t => taskView_(t, um, false));
}
function findTask_(id) {
  const t = rows_('Tasks').find(x => String(x.id) === String(id));
  if (!t) throw new Error('Задача не найдена');
  return t;
}
function getTask_(u, id) {
  const t = findTask_(id);
  if (u.role !== 'manager' && String(t.assignee) !== String(u.login)) throw new Error('Нет доступа');
  return taskView_(t, usersMap_(), true);
}
function createTask_(u, r) {
  const title = String(r.title || '').trim();
  if (!title) throw new Error('Укажите название задачи');
  const asg = rows_('Users').find(x => String(x.login) === String(r.assignee));
  if (!asg) throw new Error('Выберите исполнителя');
  let items = [];
  if (r.templateId) {
    const tpl = rows_('Templates').find(x => String(x.id) === String(r.templateId));
    if (!tpl) throw new Error('Шаблон не найден');
    items = JSON.parse(tpl.items || '[]');
  }
  const id = uid_();
  add_('Tasks', { id: id, created: Date.now(), createdBy: String(u.login), title: title, desc: String(r.desc || ''), assignee: String(asg.login),
    due: r.due ? Number(r.due) : '', status: 'new', items: JSON.stringify(items), report: '', problems: 0 });
  return { id: id };
}
function setStatus_(u, r) {
  const t = findTask_(r.id), isM = u.role === 'manager', mine = String(t.assignee) === String(u.login);
  const to = r.status;
  if (to === 'in_progress') {
    if (!mine && !isM) throw new Error('Нет доступа');
    if (t.status !== 'new') throw new Error('Задача уже в работе или закрыта');
    set_('Tasks', t._row, { status: 'in_progress', startedAt: Date.now() });
  } else if (to === 'cancelled') {
    if (!isM) throw new Error('Только для руководителя');
    set_('Tasks', t._row, { status: 'cancelled' });
  } else if (to === 'new' && isM && t.status === 'cancelled') {
    set_('Tasks', t._row, { status: 'new' });
  } else throw new Error('Недопустимый переход статуса');
  return true;
}
function deleteTask_(id) { del_('Tasks', findTask_(id)._row); return true; }

// ====== ОТЧЁТ ПО ЧЕК-ЛИСТУ ======
function photoRoot_() {
  const it = DriveApp.getFoldersByName(PHOTO_ROOT);
  if (it.hasNext()) return it.next();
  const f = DriveApp.createFolder(PHOTO_ROOT);
  try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}   // чтобы фото открывались в приложении
  return f;
}
function sub_(parent, name) { const it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); }
function saveImg_(folder, name, dataUrl) {
  const m = String(dataUrl).match(/^data:(.*?);base64,(.*)$/);
  if (!m) throw new Error('Неверный формат фото');
  return folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name)).getId();
}

function submitReport_(u, r) {
  const t = findTask_(r.id);
  if (String(t.assignee) !== String(u.login) && u.role !== 'manager') throw new Error('Нет доступа');
  if (t.status === 'done') throw new Error('Отчёт уже отправлен');
  if (t.status === 'cancelled') throw new Error('Задача отменена');
  const items = JSON.parse(t.items || '[]');
  const ans = r.answers || {}, photos = r.photos || {};
  const errs = [], problems = [];
  items.forEach((it, i) => {
    const a = ans[i] || {};
    if (it.type === 'check') {
      if (a.s !== 'ok' && a.s !== 'bad') { if (it.required !== false) errs.push('Не отмечено: ' + it.name); }
      else if (a.s === 'bad') { if (!String(a.c || '').trim()) errs.push('Опишите проблему: ' + it.name); else problems.push(it.name + ': ' + a.c); }
    } else if (it.type === 'number') {
      if (a.v === undefined || a.v === '' || isNaN(Number(a.v))) { if (it.required !== false) errs.push('Укажите число: ' + it.name); }
    } else if (it.type === 'text') {
      if (it.required !== false && !String(a.v || '').trim()) errs.push('Заполните: ' + it.name);
    } else if (it.type === 'photo') {
      if (it.required !== false && !photos[i]) errs.push('Нет фото: ' + it.name);
    }
  });
  if (!r.sign) errs.push('Нужна подпись');
  if (errs.length) throw new Error(errs.join('\n'));

  const now = new Date();
  const month = Utilities.formatDate(now, TZ, 'yyyy-MM');
  const folder = sub_(sub_(photoRoot_(), month), t.id + '_' + String(t.title).replace(/[^\wА-Яа-яЁё-]+/g, '_').slice(0, 30));
  const report = { by: String(u.login), at: now.getTime(), answers: {}, sign: '' };
  items.forEach((it, i) => {
    const a = ans[i] || {};
    if (it.type === 'check' && a.s) report.answers[i] = { s: a.s, c: String(a.c || '').trim() };
    else if (it.type === 'number' && a.v !== undefined && a.v !== '') report.answers[i] = { v: Number(a.v) };
    else if (it.type === 'text' && String(a.v || '').trim()) report.answers[i] = { v: String(a.v).trim() };
    else if (it.type === 'photo' && photos[i]) report.answers[i] = { photo: saveImg_(folder, (i + 1) + '.jpg', photos[i]) };
  });
  report.sign = saveImg_(folder, 'sign.png', r.sign);
  set_('Tasks', t._row, { status: 'done', doneAt: now.getTime(), startedAt: t.startedAt || now.getTime(), report: JSON.stringify(report),
    problems: problems.length, folder: folder.getUrl() });

  if (problems.length) notifyProblems_(t, u, items, report, problems, folder.getUrl());
  return true;
}

function notifyProblems_(t, u, items, report, problems, folderUrl) {
  try {
    const to = {};
    to[NOTIFY_EMAIL] = 1;
    rows_('Users').forEach(x => { if (x.role === 'manager' && x.email && String(x.active).toLowerCase() !== 'false') to[x.email] = 1; });
    MailApp.sendEmail(Object.keys(to).join(','), 'Задача «' + t.title + '»: есть замечания',
      'Исполнитель: ' + u.name + '\n\n' + problems.map(p => '✗ ' + p).join('\n') + '\n\nФото и подпись: ' + folderUrl);
  } catch (e) {}
}

// ====== ЛЮДИ И ШАБЛОНЫ ======
function saveUser_(r) {
  const login = String(r.login || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,20}$/.test(login)) throw new Error('Логин: 2–20 символов, латиница, цифры, . _ -');
  const name = String(r.name || '').trim();
  if (!name) throw new Error('Укажите имя');
  const role = r.role === 'manager' ? 'manager' : 'executor';
  const ex = rows_('Users').find(x => String(x.login).toLowerCase() === login);
  const pin = String(r.pin || '').trim();
  if (pin && !/^\d{4,8}$/.test(pin)) throw new Error('PIN: от 4 до 8 цифр');
  if (!ex && !pin) throw new Error('Задайте PIN');
  const active = r.active === false ? false : true;
  if (ex) {
    const managers = rows_('Users').filter(x => x.role === 'manager' && String(x.active).toLowerCase() !== 'false');
    if (ex.role === 'manager' && managers.length === 1 && (role !== 'manager' || !active)) throw new Error('Нельзя убрать последнего руководителя');
    const patch = { name: name, role: role, email: String(r.email || ''), active: active };
    if (pin) patch.pin = pin;
    set_('Users', ex._row, patch);
  } else {
    add_('Users', { login: login, name: name, pin: pin, role: role, email: String(r.email || ''), active: active });
  }
  return true;
}
function checkItems_(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('Добавьте хотя бы один пункт');
  return items.map(it => {
    const name = String(it.name || '').trim();
    if (!name) throw new Error('У пункта нет названия');
    const type = ['check', 'number', 'text', 'photo'].indexOf(it.type) >= 0 ? it.type : 'check';
    return { name: name, type: type, group: String(it.group || '').trim(), required: it.required !== false };
  });
}
function saveTemplate_(r) {
  const name = String(r.name || '').trim();
  if (!name) throw new Error('Укажите название шаблона');
  const items = JSON.stringify(checkItems_(r.items));
  const ex = r.id ? rows_('Templates').find(x => String(x.id) === String(r.id)) : null;
  if (ex) set_('Templates', ex._row, { name: name, items: items });
  else add_('Templates', { id: uid_(), name: name, items: items });
  return true;
}
function deleteTemplate_(id) {
  const t = rows_('Templates').find(x => String(x.id) === String(id));
  if (t) del_('Templates', t._row);
  return true;
}

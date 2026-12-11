// ====== TELEGRAM-БОТ ОСМОТРА АВТО ======
// Работает вместе с Code.gs (CHECK, DAILY_CARS, journal_, rootFolder_, sub_, header_, itemNames_, normalizePlate_).
// Токен бота НЕ вписывать в код: Настройки проекта → Свойства скрипта → TG_TOKEN.
// Первый запуск: tgSetup() (подключает бота и ставит расписание), затем в боте руководитель пишет /boss.

const TG_API = 'https://api.telegram.org/';
const TG_DEADLINE = '07:45';

// ---------- Telegram API ----------
function tgToken_() {
  const t = PropertiesService.getScriptProperties().getProperty('TG_TOKEN');
  if (!t) throw new Error('Не задано свойство скрипта TG_TOKEN');
  return t;
}
function tg_(method, payload) {
  const r = UrlFetchApp.fetch(TG_API + 'bot' + tgToken_() + '/' + method, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(payload || {})
  });
  const j = JSON.parse(r.getContentText());
  if (!j.ok) throw new Error('Telegram ' + method + ': ' + j.description);
  return j.result;
}
function send_(chat, text, kb) {
  return tg_('sendMessage', { chat_id: chat, text: text, reply_markup: kb ? { inline_keyboard: kb } : undefined });
}
function trySend_(chat, text, kb) { try { return send_(chat, text, kb); } catch (e) { Logger.log('send ' + chat + ': ' + e.message); return null; } }
function edit_(chat, mid, text, kb) {
  try { tg_('editMessageText', { chat_id: chat, message_id: mid, text: text, reply_markup: { inline_keyboard: kb || [] } }); } catch (e) { Logger.log('edit: ' + e.message); }
}
function savePhoto_(fileId, folder, name) {
  const f = tg_('getFile', { file_id: fileId });
  const r = UrlFetchApp.fetch(TG_API + 'file/bot' + tgToken_() + '/' + f.file_path);
  return folder.createFile(r.getBlob().setName(name).setContentType('image/jpeg')).getId();
}

// ---------- Хранилище ----------
function props_() { return PropertiesService.getScriptProperties(); }
function getJ_(key, def) { const v = props_().getProperty(key); return v ? JSON.parse(v) : def; }
function setJ_(key, val) { props_().setProperty(key, JSON.stringify(val)); }
const getS_ = chat => getJ_('S_' + chat, null);
const setS_ = (chat, s) => setJ_('S_' + chat, s);
const delS_ = chat => props_().deleteProperty('S_' + chat);
const getU_ = chat => getJ_('U_' + chat, null);
function setU_(chat, u) {
  setJ_('U_' + chat, u);
  const idx = getJ_('TG_USERS', []);
  if (idx.indexOf(chat) < 0) { idx.push(chat); setJ_('TG_USERS', idx); }
}
function delU_(chat) { props_().deleteProperty('U_' + chat); setJ_('TG_USERS', getJ_('TG_USERS', []).filter(x => x !== chat)); }
const managers_ = () => getJ_('TG_MANAGERS', []);
const isManager_ = chat => managers_().indexOf(chat) >= 0;
const carByPlate_ = plate => DAILY_CARS.filter(c => c.plate === plate)[0];
const today_ = () => Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
const toManagers_ = (text, kb) => managers_().forEach(m => trySend_(m, text, kb));

// ---------- Вход webhook ----------
function tgWebhook_(u) {
  const out = ContentService.createTextOutput('ok');
  const lock = LockService.getScriptLock();
  try { lock.waitLock(25000); } catch (e) { return out; }
  try {
    const cache = CacheService.getScriptCache(), k = 'UPD_' + u.update_id;
    if (cache.get(k)) return out;   // Telegram иногда повторяет доставку
    cache.put(k, '1', 21600);
    tgHandle_(u);
  } catch (err) {
    Logger.log('tg error: ' + (err.stack || err));
    try { MailApp.sendEmail(EMAIL, 'Telegram-бот: ошибка', String(err.stack || err)); } catch (e) {}
    const chat = (u.message && u.message.chat.id) || (u.callback_query && u.callback_query.message.chat.id);
    if (chat) trySend_(chat, 'Что-то пошло не так. Попробуйте ещё раз или отправьте /cancel.');
  } finally { lock.releaseLock(); }
  return out;
}

function tgHandle_(u) {
  if (u.callback_query) return tgCallback_(u.callback_query);
  const m = u.message;
  if (!m || m.chat.type !== 'private') return;
  const chat = m.chat.id;
  if (m.photo) return tgPhoto_(chat, m);
  const text = String(m.text || '').trim();
  if (!text) return;
  if (text[0] === '/') return tgCommand_(chat, m, text);
  return tgText_(chat, text);
}

// ---------- Команды ----------
function tgCommand_(chat, m, text) {
  const cmd = text.split(/[\s@]/)[0].toLowerCase();
  if (cmd === '/cancel') { delS_(chat); return send_(chat, 'Отменено.'); }
  if (cmd === '/boss') return tgBoss_(chat);
  if (cmd === '/status') return isManager_(chat) ? tgStatus_(chat) : send_(chat, 'Команда только для руководителя.');
  if (cmd === '/people') return isManager_(chat) ? tgPeople_(chat) : send_(chat, 'Команда только для руководителя.');
  if (cmd === '/help') return send_(chat, isManager_(chat)
    ? 'Руководитель:\n/status — кто сдал осмотр сегодня\n/people — сотрудники\n/cancel — отменить действие'
    : 'Осмотр приходит каждое утро в 05:30. Нажмите «Начать осмотр» и отвечайте на вопросы.\n/cancel — отменить осмотр');
  if (cmd === '/start') {
    if (isManager_(chat)) return send_(chat, 'Вы руководитель. /status — статус осмотров, /people — сотрудники.');
    const u = getU_(chat);
    if (u && u.status === 'ok') return send_(chat, 'Вы уже зарегистрированы: ' + u.name + '. Осмотр приходит каждое утро в 05:30.');
    if (u && u.status === 'pending') return send_(chat, 'Заявка отправлена руководителю, ждите подтверждения.');
    setS_(chat, { stage: 'reg_name', username: (m.from && m.from.username) || '' });
    return send_(chat, 'Здравствуйте! Это бот ежедневного осмотра авто. Как вас зовут (фамилия и имя)?');
  }
  return send_(chat, 'Не знаю такой команды. /help');
}

function tgBoss_(chat) {
  const list = managers_();
  if (list.indexOf(chat) >= 0) return send_(chat, 'Вы уже руководитель.');
  if (list.length) return send_(chat, 'Руководитель уже назначен.');
  setJ_('TG_MANAGERS', [chat]);
  delS_(chat);
  send_(chat, 'Вы назначены руководителем. Сюда будут приходить отчёты об осмотрах и замечания.\n/status — статус сегодня\n/people — сотрудники');
  getJ_('TG_USERS', []).forEach(id => { const u = getU_(id); if (u && u.status === 'pending') tgAskApprove_(id, u); });
}

function tgPeople_(chat) {
  const rows = getJ_('TG_USERS', []).map(id => ({ id: id, u: getU_(id) })).filter(x => x.u);
  if (!rows.length) return send_(chat, 'Сотрудников пока нет.');
  rows.forEach(x => send_(chat, x.u.name + ' — ' + (x.u.cars || []).join(', ') + (x.u.status === 'pending' ? ' (ожидает подтверждения)' : ''),
    [[{ text: 'Удалить', callback_data: 'rm:' + x.id }]]));
}

function tgStatus_(chat) {
  const lines = DAILY_CARS.map(c => {
    const d = doneToday_(c.plate);
    return (d ? '✅ ' : '⏳ ') + c.plate + ' ' + c.model + (d ? ' — ' + d.driver + ', ' + Utilities.formatDate(d.at, TZ, 'HH:mm') : ' — не сдан');
  });
  send_(chat, 'Осмотры на ' + Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy') + ':\n' + lines.join('\n'));
}

function doneToday_(plate) {
  const sh = journal_(), n = sh.getLastRow();
  if (n < 2) return null;
  const start = Math.max(2, n - 100), day = today_();
  const vals = sh.getRange(start, 1, n - start + 1, 3).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    const d = vals[i][0];
    if (d instanceof Date && Utilities.formatDate(d, TZ, 'yyyy-MM-dd') === day && normalizePlate_(vals[i][2]) === plate)
      return { driver: vals[i][1], at: d };
  }
  return null;
}

// ---------- Регистрация ----------
function carsKb_(sel) {
  const rows = DAILY_CARS.map((c, i) => [{ text: (sel[c.plate] ? '✅ ' : '⬜ ') + c.plate + ' ' + c.model, callback_data: 'rc:' + i }]);
  rows.push([{ text: 'Готово', callback_data: 'rc:done' }]);
  return rows;
}
function tgAskApprove_(id, u) {
  toManagers_('Новая заявка: ' + u.name + (u.username ? ' (@' + u.username + ')' : '') + '\nМашины: ' + (u.cars || []).join(', '),
    [[{ text: 'Принять', callback_data: 'ap:' + id }, { text: 'Отклонить', callback_data: 'rj:' + id }]]);
}

// ---------- Текстовые ответы ----------
function tgText_(chat, text) {
  const s = getS_(chat);
  if (!s) return send_(chat, 'Нажмите кнопку «Начать осмотр» в утреннем сообщении или отправьте /help.');
  if (s.stage === 'reg_name') {
    if (text.length < 3) return send_(chat, 'Введите фамилию и имя.');
    s.name = text.slice(0, 60); s.stage = 'reg_cars'; s.sel = {}; setS_(chat, s);
    return send_(chat, 'Какими машинами вы пользуетесь? Отметьте и нажмите «Готово».', carsKb_(s.sel));
  }
  if (s.stage === 'cmt') {
    const g = CHECK[s.g];
    Object.keys(s.sel).forEach(i => { if (s.sel[i]) s.bad[g[1][i]] = 1; });
    s.comments.push(g[0] + ': ' + text);
    s.g++; setS_(chat, s);
    return askGroup_(chat, s);
  }
  if (s.stage === 'odo') {
    const odo = Number(text.replace(/\s/g, '').replace(',', '.'));
    if (!isFinite(odo) || odo <= 0 || odo > 2000000) return send_(chat, 'Введите пробег числом, например 84210.');
    const last = Number(props_().getProperty('ODO_' + s.plate)) || 0;
    if (last && odo < last && s.odoWarn !== odo) {
      s.odoWarn = odo; setS_(chat, s);
      return send_(chat, 'Пробег меньше прошлого (' + last + ' км). Если вы уверены, отправьте это число ещё раз, иначе введите верное.');
    }
    s.odo = odo; s.stage = 'photo'; setS_(chat, s);
    return askPhoto_(chat, s);
  }
  if (s.stage === 'rem') { s.remark = text.slice(0, 500); return askConfirm_(chat, s); }
  if (s.stage === 'photo') return send_(chat, 'Сейчас нужно отправить фото.');
  return send_(chat, 'Используйте кнопки под сообщением или /cancel.');
}

// ---------- Кнопки ----------
function tgCallback_(cb) {
  const chat = cb.message.chat.id, mid = cb.message.message_id, d = String(cb.data || '');
  try { tg_('answerCallbackQuery', { callback_query_id: cb.id }); } catch (e) {}
  const s = getS_(chat);

  // руководитель
  if (/^(ap|rj|rm):/.test(d)) {
    if (!isManager_(chat)) return;
    const id = Number(d.split(':')[1]), u = getU_(id);
    if (!u) return edit_(chat, mid, 'Сотрудник уже удалён.');
    if (d[0] === 'a') { u.status = 'ok'; setU_(id, u); edit_(chat, mid, '✅ Принят: ' + u.name); trySend_(id, 'Вы подтверждены. Осмотр придёт завтра в 05:30. Начать сейчас не нужно.'); }
    else if (d.slice(0, 2) === 'rj') { delU_(id); edit_(chat, mid, 'Отклонено: ' + u.name); trySend_(id, 'Заявка отклонена.'); }
    else { delU_(id); delS_(id); edit_(chat, mid, 'Удалён: ' + u.name); trySend_(id, 'Ваш доступ отключён.'); }
    return;
  }

  // регистрация
  if (d.indexOf('rc:') === 0) {
    if (!s || s.stage !== 'reg_cars') return;
    if (d === 'rc:done') {
      const cars = DAILY_CARS.filter(c => s.sel[c.plate]).map(c => c.plate);
      if (!cars.length) return send_(chat, 'Отметьте хотя бы одну машину.');
      const u = { name: s.name, cars: cars, status: 'pending', username: s.username || '' };
      setU_(chat, u); delS_(chat);
      edit_(chat, mid, 'Спасибо, ' + s.name + '! Заявка отправлена руководителю.');
      if (managers_().length) tgAskApprove_(chat, u); else send_(chat, 'Руководитель ещё не назначен. Заявка сохранена.');
      return;
    }
    const car = DAILY_CARS[Number(d.slice(3))];
    if (car) { s.sel[car.plate] = !s.sel[car.plate]; setS_(chat, s); edit_(chat, mid, cb.message.text, carsKb_(s.sel)); }
    return;
  }

  // начать осмотр
  if (d.indexOf('go:') === 0) return tgStartInspection_(chat, d.slice(3));

  if (!s || !s.plate) return send_(chat, 'Этот осмотр уже закрыт. Дождитесь следующего сообщения.');

  if (d === 'g:ok' && s.stage === 'grp') { s.g++; setS_(chat, s); edit_(chat, mid, cb.message.text + '\n✅ Всё ОК'); return askGroup_(chat, s); }
  if (d === 'g:bad' && s.stage === 'grp') {
    s.stage = 'sel'; s.sel = {}; setS_(chat, s);
    return edit_(chat, mid, CHECK[s.g][0] + ': отметьте, что не в порядке', selKb_(s));
  }
  if (d.indexOf('t:') === 0 && s.stage === 'sel') {
    const i = Number(d.slice(2)); s.sel[i] = !s.sel[i]; setS_(chat, s);
    return edit_(chat, mid, CHECK[s.g][0] + ': отметьте, что не в порядке', selKb_(s));
  }
  if (d === 'g:done' && s.stage === 'sel') {
    const any = Object.keys(s.sel).some(i => s.sel[i]);
    if (!any) { s.g++; s.stage = 'grp'; setS_(chat, s); edit_(chat, mid, CHECK[s.g - 1][0] + ': ✅ Всё ОК'); return askGroup_(chat, s); }
    s.stage = 'cmt'; setS_(chat, s);
    edit_(chat, mid, CHECK[s.g][0] + ': отмечено — ' + CHECK[s.g][1].filter((n, i) => s.sel[i]).join(', '));
    return send_(chat, 'Опишите проблему текстом одним сообщением.');
  }
  if (d === 'rk:none' && s.stage === 'rem') { s.remark = ''; return askConfirm_(chat, s); }
  if (d === 'cf:no' && s.stage === 'cf') { delS_(chat); return edit_(chat, mid, 'Осмотр отменён. Чтобы пройти заново, нажмите «Начать осмотр».'); }
  if (d === 'cf:yes' && s.stage === 'cf') { edit_(chat, mid, cb.message.text); return finishInspection_(chat, s); }
}

function selKb_(s) {
  const rows = CHECK[s.g][1].map((n, i) => [{ text: (s.sel[i] ? '❌ ' : '⬜ ') + n, callback_data: 't:' + i }]);
  rows.push([{ text: 'Готово', callback_data: 'g:done' }]);
  return rows;
}

// ---------- Осмотр ----------
function tgStartInspection_(chat, plate) {
  const u = getU_(chat);
  if (!u || u.status !== 'ok') return send_(chat, 'Вы не подтверждены руководителем.');
  const car = carByPlate_(plate);
  if (!car) return send_(chat, 'Машина не найдена.');
  const done = doneToday_(plate);
  if (done) return send_(chat, 'Осмотр ' + plate + ' уже сдан сегодня (' + done.driver + ').');
  const s = getS_(chat);
  if (s && s.plate && s.plate !== plate) return send_(chat, 'Сначала закончите осмотр ' + s.plate + ' или отправьте /cancel.');
  const ns = { plate: plate, name: u.name, stage: 'grp', g: 0, bad: {}, comments: [], photos: [], startedAt: Date.now() };
  setS_(chat, ns);
  send_(chat, 'Осмотр ' + plate + ' · ' + car.model + '. Это займёт 3–5 минут.');
  askGroup_(chat, ns);
}

function askGroup_(chat, s) {
  if (s.g >= CHECK.length) { s.stage = 'odo'; setS_(chat, s); return send_(chat, 'Введите пробег по одометру, км (число).'); }
  s.stage = 'grp'; setS_(chat, s);
  const g = CHECK[s.g];
  return send_(chat, 'Шаг ' + (s.g + 1) + '/' + CHECK.length + ' · ' + g[0] + '\n' + g[1].map(n => '• ' + n).join('\n') + '\n\nВсё в порядке?',
    [[{ text: 'Всё ОК', callback_data: 'g:ok' }, { text: 'Есть замечания', callback_data: 'g:bad' }]]);
}

const PHOTO_STEPS = ['Фото 1/3: машина спереди', 'Фото 2/3: машина сзади', 'Фото 3/3: одометр (приборная панель с пробегом)'];
function askPhoto_(chat, s) { return send_(chat, PHOTO_STEPS[s.photos.length]); }

function tgPhoto_(chat, m) {
  const s = getS_(chat);
  if (!s || s.stage !== 'photo') return send_(chat, 'Сейчас фото не нужно.');
  if (s.photos.length >= 3) return;
  const fid = m.photo[m.photo.length - 1].file_id;
  s.photos.push(fid); setS_(chat, s);
  if (s.photos.length < 3) return askPhoto_(chat, s);
  s.stage = 'rem'; setS_(chat, s);
  return send_(chat, 'Есть ещё замечания? Напишите текстом или нажмите «Нет замечаний».', [[{ text: 'Нет замечаний', callback_data: 'rk:none' }]]);
}

function summary_(s) {
  const bad = Object.keys(s.bad);
  return s.plate + ' · ' + (carByPlate_(s.plate) || {}).model + '\nПробег: ' + s.odo + ' км\n' +
    (bad.length ? 'Не в порядке: ' + bad.join(', ') + '\n' + s.comments.join('\n') : 'Замечаний по чек-листу нет') +
    (s.remark ? '\nДоп. замечание: ' + s.remark : '');
}
function askConfirm_(chat, s) {
  s.stage = 'cf'; setS_(chat, s);
  return send_(chat, 'Проверьте:\n' + summary_(s) + '\n\nПодтверждаете осмотр?',
    [[{ text: 'Подтверждаю', callback_data: 'cf:yes' }, { text: 'Отменить', callback_data: 'cf:no' }]]);
}

function finishInspection_(chat, s) {
  if (doneToday_(s.plate)) { delS_(chat); return send_(chat, 'Осмотр ' + s.plate + ' уже сдан другим водителем.'); }
  const now = new Date();
  const folder = sub_(sub_(rootFolder_(), Utilities.formatDate(now, TZ, 'yyyy-MM')), Utilities.formatDate(now, TZ, 'yyyy-MM-dd_HHmm') + '_' + s.plate);
  s.photos.forEach((fid, i) => savePhoto_(fid, folder, (i + 1) + '.jpg'));
  const bad = Object.keys(s.bad), remark = (s.remark || '').trim();
  const problemsText = (bad.length ? bad.join('; ') + (s.comments.length ? ' — ' + s.comments.join(' | ') : '') : '') + (remark ? (bad.length ? ' | ' : '') + remark : '');
  const row = [now, s.name, s.plate, s.odo, bad.length + (remark && !bad.length ? 1 : 0)]
    .concat(itemNames_().map(n => (s.bad[n] ? 'НЕТ' : 'ОК')))
    .concat([problemsText, folder.getUrl()]);
  journal_().appendRow(row);
  delS_(chat);

  const toNote = tgMileage_(s.plate, s.odo);
  const report = (problemsText ? '⚠ ' : '✅ ') + 'Осмотр принят\n' + summary_(s) + '\nВодитель: ' + s.name + ', ' + Utilities.formatDate(now, TZ, 'HH:mm') + '\nФото: ' + folder.getUrl() + (toNote ? '\n\n' + toNote : '');
  managers_().forEach(m => {
    trySend_(m, report);
    try { tg_('sendMediaGroup', { chat_id: m, media: s.photos.map((f, i) => ({ type: 'photo', media: f, caption: i === 0 ? s.plate : undefined })) }); } catch (e) { Logger.log('media: ' + e.message); }
  });
  if (problemsText && NOTIFY_ON_PROBLEMS) { try { MailApp.sendEmail(EMAIL, 'Осмотр: замечания — ' + s.plate, report); } catch (e) {} }
  send_(chat, 'Осмотр принят. Спасибо!');
}

// ---------- Пробег и ТО (без HubEx) ----------
function tgMileage_(plate, odo) {
  const p = props_(), key = 'SVC_' + plate;
  const st = getJ_(key, null) || { last: odo };
  const next = st.last + SERVICE_INTERVAL_KM;
  p.setProperty('ODO_' + plate, String(odo));
  let note = '';
  if (odo >= next - SERVICE_WARN_KM && st.alerted !== next) {
    note = '🔧 Скоро ТО: ' + plate + ', пробег ' + odo + ' км, плановое ТО на ' + next + ' км (осталось ' + (next - odo) + ' км).';
    st.alerted = next;
    try { MailApp.sendEmail(EMAIL, 'Скоро ТО — ' + plate, note); } catch (e) {}
  }
  setJ_(key, st);
  return note;
}

// ---------- Расписание ----------
// 05:30 — рассылка водителям
function dailyCarsTelegram() {
  const users = getJ_('TG_USERS', []).map(id => ({ id: id, u: getU_(id) })).filter(x => x.u && x.u.status === 'ok');
  const noDriver = [];
  DAILY_CARS.forEach(c => {
    const ds = users.filter(x => (x.u.cars || []).indexOf(c.plate) >= 0);
    if (!ds.length) noDriver.push(c.plate + ' ' + c.model);
    ds.forEach(x => trySend_(x.id, 'Осмотр: ' + c.plate + ' · ' + c.model + '\nСрок: до ' + TG_DEADLINE,
      [[{ text: 'Начать осмотр', callback_data: 'go:' + c.plate }]]));
  });
  if (noDriver.length) toManagers_('Нет водителя у машин:\n' + noDriver.join('\n'));
}

// 07:50 — сводка руководителю и напоминание водителям
function checkDailyTelegram() {
  const open = DAILY_CARS.filter(c => !doneToday_(c.plate));
  const day = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy');
  if (!open.length) return toManagers_('✅ Осмотр авто ' + day + ': все ' + DAILY_CARS.length + ' машин сданы.');
  toManagers_('⏳ Осмотр авто ' + day + ': не сдано ' + open.length + ' из ' + DAILY_CARS.length + '\n' + open.map(c => c.plate + ' ' + c.model).join('\n'));
  getJ_('TG_USERS', []).forEach(id => {
    const u = getU_(id);
    if (!u || u.status !== 'ok') return;
    open.filter(c => (u.cars || []).indexOf(c.plate) >= 0).forEach(c =>
      trySend_(id, 'Напоминание: осмотр ' + c.plate + ' не сдан. Срок был до ' + TG_DEADLINE + '.', [[{ text: 'Начать осмотр', callback_data: 'go:' + c.plate }]]));
  });
}

// ---------- Первичная настройка ----------
function tgSetup() {
  const url = props_().getProperty('TG_URL') || ScriptApp.getService().getUrl();
  if (!url || !/\/exec$/.test(url)) throw new Error('Нет адреса веб-приложения. Сделайте развёртывание (Веб-приложение, доступ: Все) или задайте свойство TG_URL.');
  ScriptApp.getProjectTriggers().filter(t => ['dailyCarsTelegram', 'checkDailyTelegram'].indexOf(t.getHandlerFunction()) >= 0).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyCarsTelegram').timeBased().everyDays(1).atHour(5).nearMinute(30).create();
  ScriptApp.newTrigger('checkDailyTelegram').timeBased().everyDays(1).atHour(7).nearMinute(50).create();
  tg_('setWebhook', { url: url, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  tg_('setMyCommands', { commands: [
    { command: 'start', description: 'Регистрация' }, { command: 'status', description: 'Статус осмотров (руководитель)' },
    { command: 'people', description: 'Сотрудники (руководитель)' }, { command: 'cancel', description: 'Отменить действие' }, { command: 'help', description: 'Помощь' }] });
  const me = tg_('getMe');
  Logger.log('Бот подключён: @' + me.username + '. Webhook: ' + url + '. Откройте бота и отправьте /boss.');
}
function tgInfo() { Logger.log(JSON.stringify(tg_('getWebhookInfo'))); }

// ====== НАСТРОЙКИ ======
const EMAIL = 'N_A_Z_I_K@mail.ru';   // куда слать отчёты
const ACCESS_CODE = '';                  // например '2468'. Пусто = без кода
const NOTIFY_ON_PROBLEMS = true;         // сразу письмо, если есть замечания
const ROOT_FOLDER = 'Осмотры авто';      // папка на Google Диске
const TZ = 'Asia/Almaty';

// HubEx
const HUBEX_ENABLED = true;
const HUBEX_API = 'https://api.hubex.ru/fsm';
const HUBEX_TASK_TYPE_ID = 1;  // 1 = Внеплановая (ID типа заявки, см. hubexShowIds)
const HUBEX_COMPANY_ID = 6;
const HUBEX_ASSET_TYPE_ID = 2;
const HUBEX_ASSET_CLASS_ID = 1;
const HUBEX_PARENT_ASSET_ID = 772710;
const HUBEX_AUTO_CLOSE = true;  // осмотр сразу доводится до финальной стадии (false = оставлять «Новой»)
const HUBEX_TO_TASK_TYPE_ID = 11; // тип заявки для напоминания о ТО (11 = Плановая ППР)
const SERVICE_INTERVAL_KM = 10000; // ТО каждые N км
const SERVICE_WARN_KM = 500;       // предупреждать за N км до ТО
// Сервисный токен НЕ вписывать сюда: Настройки проекта → Свойства скрипта → HUBEX_SERVICE_TOKEN

const CHECK = [
  ['Кузов', ['Повреждения кузова', 'Стёкла и зеркала', 'Чистота кузова']],
  ['Свет', ['Фары (ближний/дальний)', 'Габариты и поворотники', 'Стоп-сигналы']],
  ['Колёса', ['Давление и износ шин', 'Диски и гайки', 'Запасное колесо']],
  ['Жидкости', ['Масло', 'Антифриз', 'Омывающая жидкость']],
  ['Салон и комплект', ['Ремни безопасности', 'Огнетушитель', 'Аптечка', 'Знак аварийной остановки', 'Документы на авто']]
];

// ====== ВЕБ-ПРИЛОЖЕНИЕ ======
function doGet() {
  const t = HtmlService.createTemplateFromFile('Index');
  t.checkJson = JSON.stringify(CHECK);
  t.needCode = ACCESS_CODE !== '';
  return t.evaluate()
    .setTitle('Осмотр авто')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  let out;
  try {
    const body = JSON.parse(e.postData.contents);
    if (body && body.update_id !== undefined) return tgWebhook_(body);   // Telegram-бот (Bot.gs)
    out = submitReport(body);
  }
  catch (err) { out = { ok: false, error: String(err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function submitReport(d) {
  if (ACCESS_CODE && d.code !== ACCESS_CODE) throw new Error('Неверный код доступа');
  if (!d.driver || !d.plate || !d.odo) throw new Error('Не заполнены данные');
  if (!d.photos || !d.photos.front || !d.photos.back || !d.photos.odo) throw new Error('Нет всех 3 фото');

  d.plate = normalizePlate_(d.plate);   // автоисправление раскладки и регистра
  const names = itemNames_();
  const problems = names.filter(n => d.items[n] && d.items[n].s === 'bad');
  names.forEach(n => { if (!d.items[n]) throw new Error('Не отмечен пункт: ' + n); });

  const now = new Date();
  const month = Utilities.formatDate(now, TZ, 'yyyy-MM');
  const stamp = Utilities.formatDate(now, TZ, 'yyyy-MM-dd_HHmm');
  const plate = String(d.plate).replace(/[^\wА-Яа-яЁё-]+/g, '_');
  const folder = sub_(sub_(rootFolder_(), month), stamp + '_' + plate);

  saveImg_(folder, '1_front.jpg', d.photos.front);
  saveImg_(folder, '2_back.jpg', d.photos.back);
  saveImg_(folder, '3_odometer.jpg', d.photos.odo);
  if (d.sign) saveImg_(folder, '4_signature.png', d.sign);

  const problemsText = problems.map(n => n + ': ' + d.items[n].c).join('; ');
  const row = [now, d.driver, d.plate, Number(d.odo), problems.length]
    .concat(names.map(n => d.items[n].s === 'ok' ? 'ОК' : 'НЕТ'))
    .concat([problemsText, folder.getUrl()]);
  journal_().appendRow(row);

  if (NOTIFY_ON_PROBLEMS && problems.length) {
    try {
      MailApp.sendEmail(EMAIL, 'Осмотр: замечания — ' + d.plate,
        'Водитель: ' + d.driver + '\nГосномер: ' + d.plate + '\nПробег: ' + d.odo + ' км\n\n' +
        problems.map(n => '✗ ' + n + ': ' + d.items[n].c).join('\n') + '\n\nФото: ' + folder.getUrl());
    } catch (e) {}
  }

  // Отправка в HubEx. Если ошибка — осмотр уже сохранён на Диске, а вам придёт письмо.
  if (HUBEX_ENABLED) {
    try {
      sendToHubex_(d, names, problems, folder.getUrl());
    } catch (err) {
      try {
        MailApp.sendEmail(EMAIL, 'Осмотр: ошибка отправки в HubEx — ' + d.plate,
          String(err.message || err) + '\n\nФото: ' + folder.getUrl());
      } catch (e) {}
    }
  }
  return { ok: true };
}

// ====== HUBEX ======
function hubexToken_() {
  const cache = CacheService.getScriptCache();
  let t = cache.get('HUBEX_AT');
  if (t) return t;
  const r = UrlFetchApp.fetch(HUBEX_API + '/AUTHZ/AccessTokens', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ serviceToken: PropertiesService.getScriptProperties().getProperty('HUBEX_SERVICE_TOKEN') })
  });
  if (r.getResponseCode() >= 300) throw new Error('HubEx auth ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  t = JSON.parse(r.getContentText()).access_token;
  cache.put('HUBEX_AT', t, 1500);   // токен живёт 30 минут
  return t;
}

function hubex_(method, path, body) {
  const opt = {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + hubexToken_(), 'X-Application-ID': '5' }
  };
  if (body !== undefined) opt.payload = JSON.stringify(body);
  const r = UrlFetchApp.fetch(HUBEX_API + path, opt);
  if (r.getResponseCode() >= 300) {
    throw new Error('HubEx ' + method + ' ' + path + ' ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  }
  const txt = r.getContentText();
  return txt ? JSON.parse(txt) : {};
}

function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function sendToHubex_(d, names, problems, folderUrl) {
  const errs = [];
  const step = (title, fn) => { try { return fn(); } catch (e) { errs.push(title + ': ' + String(e.message || e)); return null; } };

  const plate = String(d.plate).trim().toUpperCase();
  const odo = Number(d.odo);
  const assetID = step('объект (машина)', () => hubexAssetId_(plate));

  const lines = ['Осмотр авто', 'Водитель: ' + d.driver, 'Госномер: ' + d.plate, 'Пробег: ' + d.odo + ' км',
    'Замечаний: ' + problems.length, ''];
  names.forEach(n => lines.push((d.items[n].s === 'ok' ? '✓ ' : '✗ ') + n +
    (d.items[n].s === 'bad' && d.items[n].c ? ': ' + d.items[n].c : '')));
  lines.push('', 'Фото на Диске: ' + folderUrl);

  const body = {
    taskTypeID: HUBEX_TASK_TYPE_ID, RequestMethodID: 4,
    Notes: lines.join('\n'),
    NotesHtml: lines.map(l => '<p>' + esc_(l) + '</p>').join('')
  };
  if (HUBEX_COMPANY_ID) body.companyID = HUBEX_COMPANY_ID;
  if (assetID) body.assetID = assetID;
  let task;
  try {
    task = hubex_('post', '/WORK/Tasks', body);
  } catch (e) {
    if (!body.assetID) throw e;
    errs.push('привязка к машине: ' + String(e.message || e));
    delete body.assetID;   // осмотр не теряем: создаём заявку без привязки к машине
    task = hubex_('post', '/WORK/Tasks', body);
  }

  step('фото и подпись', () => {
    [['1_front.jpg', d.photos.front], ['2_back.jpg', d.photos.back],
     ['3_odometer.jpg', d.photos.odo], ['4_signature.png', d.sign]].forEach(f => {
      if (!f[1]) return;
      const m = String(f[1]).match(/^data:(.*?);base64,(.*)$/);
      if (!m) return;
      hubexUpload_(task.id, f[0], m[1], m[2]);
    });
  });
  step('чек-лист', () => fillChecklist_(task.id, d, names));
  step('пробег и ТО', () => updateMileage_(plate, odo, assetID));
  step('закрытие заявки', () => closeTask_(task.id));

  if (errs.length) throw new Error('Заявка ' + task.number + ' создана, но были ошибки:\n' + errs.join('\n'));
  return task.number;
}

// Находит машину в «Объекты | Оборудование» по госномеру, а если нет — создаёт.
function hubexAssetId_(plate) {
  const found = hubex_('get', '/ES/Assets?searchText=' + encodeURIComponent(plate)) || {};
  const ids = Object.keys(found);
  for (let i = 0; i < ids.length; i++) {
    const a = found[ids[i]];
    if (a && String(a.name).trim().toUpperCase() === plate) { const id = Number(a.id || ids[i]); hubexEnsureDistrict_(id); return id; }
  }
  if (!HUBEX_COMPANY_ID || !HUBEX_ASSET_TYPE_ID || !HUBEX_ASSET_CLASS_ID) {
    throw new Error('Не заданы HUBEX_COMPANY_ID / HUBEX_ASSET_TYPE_ID / HUBEX_ASSET_CLASS_ID (запустите hubexShowRefs)');
  }
  const created = hubex_('post', '/ES/Assets', { Name: plate, CompanyID: HUBEX_COMPANY_ID, AssetTypeID: HUBEX_ASSET_TYPE_ID,
    AssetClassID: HUBEX_ASSET_CLASS_ID, IsMobileAsset: true, IsInheritParentDistricts: false, IsAutoPublish: true,
    ParentID: HUBEX_PARENT_ASSET_ID || undefined });
  hubexEnsureDistrict_(created.id);
  return created.id;
}

// Пишет пробег и «следующее ТО» в поля объекта; при подходе ТО создаёт заявку и шлёт письмо.
function updateMileage_(plate, odo, assetID) {
  const p = PropertiesService.getScriptProperties();
  const key = 'SVC_' + plate;
  const st = JSON.parse(p.getProperty(key) || 'null') || { last: odo };
  const next = st.last + SERVICE_INTERVAL_KM;

  const aOdo = Number(p.getProperty('HUBEX_ATTR_ODO')), aNext = Number(p.getProperty('HUBEX_ATTR_NEXT'));
  if (assetID && aOdo && aNext) {
    const body = [{ assetID: assetID, data: [{ attributeID: aOdo, value: String(odo) }, { attributeID: aNext, value: String(next) }] }];
    try { hubex_('put', '/ES/AssetAttributes/v2', body); } catch (e) { hubex_('post', '/ES/AssetAttributes/v2', body); }
  }
  if (odo >= next - SERVICE_WARN_KM && st.alerted !== next) {
    const text = 'Машина ' + plate + ': пробег ' + odo + ' км, плановое ТО на ' + next + ' км (осталось ' + (next - odo) + ' км).';
    const t = { taskTypeID: HUBEX_TO_TASK_TYPE_ID, RequestMethodID: 4, Notes: 'ТО: ' + text, NotesHtml: '<p>' + esc_('ТО: ' + text) + '</p>' };
    if (assetID) t.assetID = assetID;
    hubex_('post', '/WORK/Tasks', t);
    try { MailApp.sendEmail(EMAIL, 'Скоро ТО — ' + plate, text); } catch (e) {}
    st.alerted = next;
  }
  p.setProperty(key, JSON.stringify(st));
}

// У объекта должен быть участок, иначе заявка не создаётся («участки типа заявки не соответствуют участкам объекта»).
function hubexEnsureDistrict_(assetID) {
  try { hubex_('put', '/ES/Assets', { assets: [assetID], isPublished: true }); } catch (e) {}   // машина должна быть опубликована
  const cur = hubex_('get', '/ES/Assets/' + assetID + '/districts');
  if (Array.isArray(cur) ? cur.length : Object.keys(cur || {}).length) return;
  const ds = hubex_('get', '/ES/Districts');
  const list = Array.isArray(ds) ? ds : Object.keys(ds || {}).map(k => Object.assign({ id: Number(k) }, ds[k]));
  const pick = list.find(x => /основн/i.test(x.name || '')) || list.find(x => x.isDefault) || list[0];
  if (!pick) throw new Error('В HubEx нет участков');
  try {
    hubex_('post', '/ES/AssetDistricts', { assetID: assetID, data: [{ id: pick.id }] });
  } catch (e) {
    hubex_('put', '/ES/Assets', { assets: [assetID], addedDistricts: [pick.id] });   // запасной способ
  }
}

// Ведёт заявку по стадиям до финальной («Выполнена»/закрыта), чтобы осмотр не висел среди активных.
function closeTask_(taskID) {
  if (!HUBEX_AUTO_CLOSE) return;
  for (let i = 0; i < 6; i++) {
    const next = hubex_('get', '/WORK/Tasks/' + taskID + '/stages/next') || {};
    const ids = Object.keys(next);
    if (!ids.length) return;
    const fin = ids.filter(k => next[k].isFinishStage);
    const pos = ids.filter(k => next[k].isPositiveResult !== false);
    const pick = (fin.length ? fin : (pos.length ? pos : ids))[0];
    hubex_('post', '/WORK/TaskStagingHistory', { taskID: taskID, taskStageID: Number(pick) });
    if (fin.length) return;
  }
}

// Прикрепляет чек-лист «Осмотр авто» к заявке и проставляет результаты по пунктам.
function fillChecklist_(taskID, d, names) {
  const clID = Number(PropertiesService.getScriptProperties().getProperty('HUBEX_CHECKLIST_ID'));
  if (!clID) return;  // чек-лист ещё не создан: запустите hubexCreateChecklist
  const added = hubex_('post', '/WORK/Tasks/' + taskID + '/checkLists', [{ checkListID: clID }]);
  const tclID = (Array.isArray(added) ? added[0] : added).id;
  const base = '/WORK/Tasks/' + taskID + '/checkLists/' + tclID + '/results';
  const res = hubex_('get', base);
  const upd = [];
  Object.keys(res).forEach(k => {
    const it = d.items[res[k].name];
    if (!it) {
      if (/^Замечания/.test(res[k].name)) {
        const bad = Object.keys(d.items).filter(n => d.items[n].s === 'bad').map(n => n + ': ' + (d.items[n].c || 'замечание'));
        if (bad.length) upd.push({ id: Number(k), value: bad.join('; ') });
      }
      return;
    }
    upd.push({ id: Number(k), isChecked: it.s === 'ok', value: it.s === 'ok' ? 'ok' : (it.s === 'bad' ? 'bad' : '') });   // пункты «ОК / Нет»
  });
  if (upd.length) hubex_('put', base, upd);
}

// Запустить ОДИН раз вручную: создаёт в HubEx чек-лист «Осмотр авто» с пунктами и запоминает его ID.
function hubexCreateChecklist() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('HUBEX_CHECKLIST_ID')) { Logger.log('Чек-лист уже создан: ' + p.getProperty('HUBEX_CHECKLIST_ID')); return; }
  const ids = hubex_('post', '/WORK/CheckLists', [{ name: 'Осмотр авто', description: 'Ежедневный осмотр автомобиля водителем' }]);
  const id = Array.isArray(ids) ? ids[0] : ids;
  const data = itemNames_().map((n, i) => ({ name: n, sortOrder: i + 1 }));
  hubex_('post', '/WORK/CheckListItems', [{ checkListID: id, data: data }]);
  p.setProperty('HUBEX_CHECKLIST_ID', String(id));
  Logger.log('Создан чек-лист ID ' + id + ', пунктов: ' + data.length);
}

// Запустить вручную один раз: покажет ID типов заявок и компаний (Вид → Журналы выполнения).
function hubexShowIds() {
  Logger.log('TaskTypes: ' + JSON.stringify(hubex_('get', '/WORK/TaskTypes')).slice(0, 2000));
  Logger.log('Companies: ' + JSON.stringify(hubex_('get', '/ES/Companies')).slice(0, 2000));
}

// Загрузка файла в заявку (multipart/form-data, как в документации HubEx).
function hubexUpload_(taskID, fileName, contentType, b64) {
  const blob = Utilities.newBlob(Utilities.base64Decode(b64), contentType, fileName);
  const r = UrlFetchApp.fetch(HUBEX_API + '/WORK/TaskAttachments/upload/fromForm', {
    method: 'post', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + hubexToken_(), 'X-Application-ID': '5' },
    payload: { taskID: String(taskID), file: blob, isPublic: 'false', isIgnorePossibleDuplication: 'true' }
  });
  if (r.getResponseCode() >= 300) throw new Error('HubEx upload ' + fileName + ' ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
}

// Запустить вручную: покажет ID компаний, типов и классов оборудования (в журнале).
function hubexShowRefs() {
  const lst = (title, m) => Logger.log(title + ': ' + Object.keys(m || {}).map(k => k + '=' + (m[k].name || m[k].nameRu || JSON.stringify(m[k]).slice(0, 40)) + (m[k].deleted ? ' (удалена)' : '')).join(' | '));
  lst('Companies', hubex_('get', '/ES/Companies'));
  lst('AssetTypes', hubex_('get', '/ES/AssetTypes'));
  lst('AssetClasses', hubex_('get', '/ES/AssetClasses'));
}

// Запустить ОДИН раз: создаёт в HubEx поля объекта «Пробег, км» и «Следующее ТО, км».
function hubexSetupAttributes() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('HUBEX_ATTR_ODO')) { Logger.log('Поля уже созданы'); return; }
  const types = hubex_('get', '/COMMON/AttributeTypes');
  Logger.log('AttributeTypes: ' + JSON.stringify(types).slice(0, 1500));
  let numID = null;
  Object.keys(types).forEach(k => {
    if (!numID && /(number|numeric|integer|decimal|float|числ|цел)/.test(JSON.stringify(types[k]).toLowerCase())) numID = Number(k);
  });
  if (!numID) throw new Error('Не нашёл числовой тип поля. Пришлите строку AttributeTypes из журнала.');
  const mk = name => ({ name: name, attributeTypeID: numID, isPublic: false, isRelevantForAsset: true });
  const r = hubex_('post', '/COMMON/Attributes', [mk('Пробег, км'), mk('Следующее ТО, км')]);
  const ids = (Array.isArray(r) ? r : Object.keys(r)).map(x => Number(x && x.id ? x.id : x));
  p.setProperty('HUBEX_ATTR_ODO', String(ids[0]));
  p.setProperty('HUBEX_ATTR_NEXT', String(ids[1]));
  Logger.log('Созданы поля: ' + ids.join(', '));
}

// Показывает стадии, на которые можно перевести заявку (смотреть в журнале). TASK_ID — любая ваша заявка-осмотр.
function hubexShowStages() {
  const TASK_ID = 89;
  Logger.log('Stages: ' + JSON.stringify(hubex_('get', '/WORK/Tasks/' + TASK_ID + '/stages/next')).slice(0, 2000));
}

// После выполненного ТО: впишите госномер и пробег ТО и запустите — отсчёт начнётся заново.
function serviceDone() {
  const PLATE = '555AAA02', KM = 12000;
  PropertiesService.getScriptProperties().setProperty('SVC_' + PLATE, JSON.stringify({ last: KM }));
}

// ====== ГОСНОМЕР: автоисправление ======
// Русские буквы, похожие на латинские (А В Е К М Н О Р С Т Х У), заменяются латинскими, пробелы и дефисы убираются.
const PLATE_MAP_ = { 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y' };
function normalizePlate_(p) {
  return String(p).toUpperCase().replace(/[\s\-_.]+/g, '').replace(/[АВЕКМНОРСТХУ]/g, c => PLATE_MAP_[c]);
}

// ====== НЕДЕЛЬНЫЙ ОТЧЁТ ПО ПРОБЕГАМ ======
// Запускается сам по понедельникам в 8:00 (настраивается через setup) и шлёт отчёт за последние 7 дней.
function sendWeeklyReport() {
  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const props = PropertiesService.getScriptProperties();
  const data = journal_().getDataRange().getValues().slice(1).filter(r => r[0] instanceof Date && r[2]);
  const byPlate = {};
  data.forEach(r => { const p = normalizePlate_(r[2]); (byPlate[p] = byPlate[p] || []).push(r); });

  const fmt = d => Utilities.formatDate(d, TZ, 'dd.MM');
  const title = 'Пробеги за неделю ' + fmt(from) + '–' + fmt(now);
  const plates = Object.keys(byPlate).sort();
  if (!plates.length) { MailApp.sendEmail(EMAIL, title, 'Осмотров пока нет.'); return; }

  const rows = plates.map(p => {
    const all = byPlate[p].sort((a, b) => a[0] - b[0]);
    const wk = all.filter(r => r[0] >= from);
    const before = all.filter(r => r[0] < from);
    const lastOdo = Number(all[all.length - 1][3]);
    let km = '—', bad = 0;
    if (wk.length) {
      const base = before.length ? Number(before[before.length - 1][3]) : Number(wk[0][3]);
      km = Number(wk[wk.length - 1][3]) - base;
      bad = wk.reduce((s, r) => s + Number(r[4] || 0), 0);
    }
    const st = JSON.parse(props.getProperty('SVC_' + p) || 'null');
    let to = '—', note = '';
    if (st) {
      const next = st.last + SERVICE_INTERVAL_KM, left = next - lastOdo;
      to = next + ' км (осталось ' + left + ')';
      note = left < 0 ? '❗ ТО просрочено' : (left <= SERVICE_WARN_KM ? '⚠ ТО скоро' : '');
    }
    return { p: p, cnt: wk.length, km: km, odo: lastOdo, bad: bad, to: to, note: note };
  });

  const cell = 'style="border:1px solid #ccc;padding:6px 10px"';
  const html = '<h3>' + title + '</h3><table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">' +
    '<tr style="background:#eee">' + ['Госномер', 'Осмотров', 'Пробег за неделю, км', 'Текущий пробег, км', 'Замечаний', 'Следующее ТО', ''].map(h => '<th ' + cell + '>' + h + '</th>').join('') + '</tr>' +
    rows.map(r => '<tr>' + [r.p, r.cnt, r.km, r.odo, r.bad, r.to, r.note].map(v => '<td ' + cell + '>' + v + '</td>').join('') + '</tr>').join('') + '</table>';
  const text = title + '\n\n' + rows.map(r => r.p + ': осмотров ' + r.cnt + ', за неделю ' + r.km + ' км, пробег ' + r.odo + ', замечаний ' + r.bad + ', ТО ' + r.to + ' ' + r.note).join('\n');
  MailApp.sendEmail({ to: EMAIL, subject: title, body: text, htmlBody: html });
}

// ====== МЕСЯЧНЫЙ ОТЧЁТ ======
// Запускается сам 1-го числа в 8:00 и шлёт отчёт за ПРОШЛЫЙ месяц.
function sendMonthlyReport() {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const label = Utilities.formatDate(prev, TZ, 'yyyy-MM');
  const data = journal_().getDataRange().getValues();
  const rows = data.slice(1).filter(r => r[0] instanceof Date && Utilities.formatDate(r[0], TZ, 'yyyy-MM') === label);

  if (!rows.length) {
    MailApp.sendEmail(EMAIL, 'Осмотры за ' + label, 'За этот месяц осмотров нет.');
    return;
  }
  const tmp = SpreadsheetApp.create('Осмотры ' + label);
  const t = tmp.getSheets()[0];
  t.setName('Осмотры');
  const out = [data[0]].concat(rows);
  t.getRange(1, 1, out.length, out[0].length).setValues(out);
  t.getRange(2, 1, rows.length, 1).setNumberFormat('dd.mm.yyyy hh:mm');
  t.setFrozenRows(1);
  t.getRange(1, 1, 1, out[0].length).setFontWeight('bold');
  t.autoResizeColumns(1, 5);
  SpreadsheetApp.flush();

  const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx',
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
  const blob = res.getBlob().setName('osmotr_' + label + '.xlsx');
  const withProblems = rows.filter(r => r[4] > 0).length;
  MailApp.sendEmail({
    to: EMAIL,
    subject: 'Отчёт по осмотрам за ' + label,
    body: 'Осмотров: ' + rows.length + '\nС замечаниями: ' + withProblems +
      '\n\nСсылки на фото — в последнем столбце файла.',
    attachments: [blob]
  });
  DriveApp.getFileById(tmp.getId()).setTrashed(true);
}

// Запустить ОДИН раз вручную: создаёт журнал и автозапуск отчёта.
function setup() {
  journal_();
  ScriptApp.getProjectTriggers()
    .filter(t => ['sendMonthlyReport', 'sendWeeklyReport', 'dailyCarTasks', 'checkDailyTasks', 'checkWeeklyTasks', 'syncHubexInspections'].indexOf(t.getHandlerFunction()) >= 0)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendMonthlyReport').timeBased().onMonthDay(1).atHour(8).create();
  ScriptApp.newTrigger('sendWeeklyReport').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
  ScriptApp.newTrigger('dailyCarTasks').timeBased().everyDays(1).atHour(6).nearMinute(0).create();    // ~06:00
  ScriptApp.newTrigger('checkWeeklyTasks').timeBased().onWeekDay(ScriptApp.WeekDay.WEDNESDAY).atHour(10).nearMinute(10).create();   // ср ~10:10
  ScriptApp.newTrigger('checkDailyTasks').timeBased().everyDays(1).atHour(18).nearMinute(10).create();   // ~18:10
  ScriptApp.newTrigger('syncHubexInspections').timeBased().everyHours(1).create();   // раз в час переносит пробег из выполненных заявок
}

// Пауза: удаляет триггеры HubEx (заявки, проверки, синхронизацию). Вернуть — запустить setup().
function pauseHubex() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['dailyCarTasks', 'checkDailyTasks', 'checkWeeklyTasks', 'syncHubexInspections'].indexOf(t.getHandlerFunction()) >= 0)
    .forEach(t => ScriptApp.deleteTrigger(t));
}

// ====== ЕЖЕДНЕВНЫЕ ЗАЯВКИ НА ОСМОТР МАШИН (каждое утро ~06:00 создаёт; ежедневные — срок до 18:00, еженедельные (weekly) — по средам до 10:00; создаёт в HubEx заявку на каждую машину) ======
// userID — ID исполнителя в HubEx. Если у машины не указан исполнитель, заявка создаётся без назначения.
const DAILY_CARS = [
  { plate: '592FW02', model: 'MAN TGL (АГП)',                 users: [2, 36] },
  { plate: '762FZ02', model: 'SsangYong Rexton Sports (АГП)', users: [2, 36] },
  { plate: '195FY02', model: 'ГАЗ A22R33-20 (Газель Next)',   users: [2, 36] },
  { plate: '171FY02', model: 'Lexus GX 550',                  users: [20] },
  { plate: '747GI02', model: 'Volkswagen Caddy',              users: [2, 36] },
  { plate: '719GA02', model: 'Volkswagen Polo',               users: [2, 36] },
  { plate: '266GZ02', model: 'Chevrolet Cobalt',              users: [31] },   // Мархиев И.Д.
  { plate: '217GZ02', model: 'Chevrolet Cobalt',              users: [33] },
  { plate: '671BES05', model: 'Isuzu Forward (АГП, аренда)',   users: [2, 36] },
  { plate: 'AHE957A',  model: 'Фронтальный погрузчик LUIGONG CLG835H', users: [2, 36], weekly: true }   // раз в неделю, среда до 10:00
];
const isDueToday_ = c => !c.weekly || Utilities.formatDate(new Date(), TZ, 'u') === '3';   // 'u': 1=пн … 3=ср


function dailyCarTasks() {
  const day = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy');
  const iso = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const from = iso + 'T06:00:00';   // окно выполнения: с 06:00 до 18:00 (еженедельные — до 10:00)
  const clID = Number(PropertiesService.getScriptProperties().getProperty('HUBEX_CHECKLIST_ID'));
  const errs = [];
  DAILY_CARS.filter(isDueToday_).forEach(c => {
    try {
      const till = iso + (c.weekly ? 'T10:00:00' : 'T18:00:00');
      const assetID = hubexAssetId_(c.plate);
      const text = 'Ежедневный осмотр ' + c.plate + ' (' + c.model + ') — ' + day + '. Если ТС не выезжало, укажите в замечаниях: «не выезжало».';
      const body = { taskTypeID: HUBEX_TASK_TYPE_ID, RequestMethodID: 4, companyID: HUBEX_COMPANY_ID,
        assetID: assetID, workTypeID: 16, Notes: text, NotesHtml: '<p>' + esc_(text) + '</p>',
        requestedStartDateTime: from, requestedFinishDateTime: till, deadline: till };   // deadline — чтобы HubEx не пересчитывал срок по своему правилу
      let t;
      try { t = hubex_('post', '/WORK/Tasks', body); }
      catch (e1) {   // у нового объекта нет вида работ «Осмотр автомобиля» — создаём заявку без него
        if (!/Вид работ/.test(String(e1.message || e1))) throw e1;
        delete body.workTypeID;
        t = hubex_('post', '/WORK/Tasks', body);
      }
      if (clID) hubex_('post', '/WORK/Tasks/' + t.id + '/checkLists', [{ checkListID: clID }]);
      if ((c.users || []).length) hubex_('post', '/WORK/TaskAssignmentHistory', c.users.map(u => ({ taskID: t.id, userID: u, scheduledStartDateTime: from, scheduledFinishDateTime: till })));   // все исполнители одним запросом
    } catch (e) { errs.push(c.plate + ': ' + (e.message || e)); }
  });
  if (errs.length) MailApp.sendEmail(EMAIL, 'Ежедневные осмотры: ошибки HubEx', errs.join('\n'));
}

// Через ~10 минут после срока (18:00; еженедельные — 10:00) шлёт письмо: какие утренние заявки на осмотр не закрыты.
function checkWeeklyTasks() { checkDailyTasks_(true); }   // среда ~10:10: еженедельные машины
function checkDailyTasks() { checkDailyTasks_(false); }   // ~18:10: все, кому сегодня положен осмотр
function checkDailyTasks_(onlyWeekly) {
  const day = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy');
  const open = [];
  DAILY_CARS.filter(c => isDueToday_(c) && (!onlyWeekly || c.weekly)).forEach(c => {
    const assetID = hubexAssetId_(c.plate);
    const list = hubex_('get', '/WORK/Tasks?limit=20&assetID=' + assetID) || {};
    const todays = Object.keys(list).map(k => list[k]).filter(t =>
      String(t.notes || '').indexOf('Ежедневный осмотр') === 0 && String(t.notes).indexOf(day) >= 0);
    if (!todays.length) { open.push(c.plate + ' (' + c.model + '): заявка не найдена'); return; }
    if (!todays.some(t => /закрыт|выполнен/i.test((t.taskStatus && t.taskStatus.name) || '')))
      open.push(c.plate + ' (' + c.model + '): не выполнен осмотр — ' +
        (todays[0].listAssignedTo || []).map(a => a.lastName + ' ' + a.firstName).join(', '));
  });
  if (open.length) MailApp.sendEmail(EMAIL, 'Осмотр авто ' + day + ': не заполнено ' + open.length, open.join('\n'));
}

// Временный доступ для проверки: пишет в журнал выполнения рабочий токен HubEx на 30 минут.
// Вставьте его ТОЛЬКО в защищённую форму Claude (не в чат). Через 30 минут он сам перестаёт работать.
function hubexTempToken() {
  CacheService.getScriptCache().remove('HUBEX_AT');
  Logger.log(hubexToken_());
}

// Проверка: запустить вручную. Показывает по каждой машине заявки «Ежедневный осмотр» за последние дни,
// отмечает дубли (больше одной заявки в день) и статусы; итог — в журнале выполнения и на почту.
function hubexAudit() {
  const out = [];
  DAILY_CARS.forEach(c => {
    try {
      const assetID = hubexAssetId_(c.plate);
      const list = hubex_('get', '/WORK/Tasks?limit=40&assetID=' + assetID) || {};
      const byDay = {};
      Object.keys(list).forEach(k => {
        const t = list[k], m = String(t.notes || '').match(/^Ежедневный осмотр .* — (\d\d\.\d\d\.\d{4})/);
        if (!m) return;
        (byDay[m[1]] = byDay[m[1]] || []).push('#' + k + ' ' + ((t.taskStatus && t.taskStatus.name) || '?') + ' [' +
          (t.listAssignedTo || []).map(a => a.lastName).join(', ') + ']');
      });
      const days = Object.keys(byDay).sort((x, y) => x.split('.').reverse().join('').localeCompare(y.split('.').reverse().join(''))).slice(-4);
      out.push(c.plate + ' (' + c.model + ')' + (days.length ? '' : ': заявок нет'));
      days.forEach(d => out.push('   ' + d + (byDay[d].length > 1 ? '  ⚠ ДУБЛЬ ×' + byDay[d].length : '') + ': ' + byDay[d].join('; ')));
    } catch (e) { out.push(c.plate + ': ОШИБКА ' + (e.message || e)); }
  });
  Logger.log(out.join('\n'));
  MailApp.sendEmail(EMAIL, 'Проверка осмотров HubEx', out.join('\n'));
}

// ====== ПРОБЕГ И ЗАМЕЧАНИЯ ИЗ ЗАЯВОК HUBEX ======
// Раз в час берёт выполненные заявки «Ежедневный осмотр», переносит пробег в карточку машины и журнал (для отчётов),
// проверяет ТО (за 500 км — письмо) и шлёт письмо, если есть замечания по машине.
const SYNC_SKIP_TASKS = [125];   // тестовые заявки, которые не нужно учитывать

function syncHubexInspections() {
  const props = PropertiesService.getScriptProperties();
  const names = itemNames_();
  const errs = [];
  DAILY_CARS.forEach(c => {
    try {
      const assetID = hubexAssetId_(c.plate);
      const list = hubex_('get', '/WORK/Tasks?limit=15&assetID=' + assetID) || {};
      Object.keys(list).forEach(k => {
        const t = list[k], id = Number(k);
        if (String(t.notes || '').indexOf('Ежедневный осмотр') !== 0) return;
        if (SYNC_SKIP_TASKS.indexOf(id) >= 0 || props.getProperty('SYNC_' + id)) return;
        if (!/закрыт|выполнен/i.test((t.taskStatus && t.taskStatus.name) || '')) return;   // ждём, пока водитель выполнит заявку
        const cl = hubex_('get', '/WORK/Tasks/' + id + '/checkLists') || {};
        const tcl = Object.keys(cl)[0];
        if (!tcl) return;
        const res = hubex_('get', '/WORK/Tasks/' + id + '/checkLists/' + tcl + '/results') || {};
        let odo = 0, remark = '', skipped = false;
        const state = {};
        Object.keys(res).forEach(rk => {
          const r = res[rk], n = String(r.name || '');
          if (/не\s*выезжал/i.test(n)) skipped = r.isChecked === true || /^(ok|да|yes|true|1)$/i.test(String(r.value || '').trim());   // пункт «ТС не выезжало»
          else if (/^Пробег/.test(n)) odo = Number(String(r.value || '').replace(/\s/g, '')) || 0;
          else if (/^Замечания/.test(n)) remark = String(r.value || '').trim();
          else state[n] = String(r.value || '');
        });
        if (skipped) {   // машина не выезжала: фиксируем в отдельном листе, пробег и замечания не требуются
          const dr = (t.listAssignedTo || [t.assignedTo]).filter(Boolean).map(a => a.lastName + ' ' + (a.firstName || '')).join(', ');
          skipLog_().appendRow([new Date(), dr, c.plate, 'Не выезжало', 'https://app.hubex.ru/alcity-stroy/tasks/' + id]);
          props.setProperty('SYNC_' + id, '1');
          return;
        }
        if (!odo) return;   // пробег не введён — не учитываем
        const bad = names.filter(n => state[n] === 'bad');
        const remarkReal = remark && !/^(нет|нету|не\s*(имеется|выявлено)|ок|ok|-|—|\.)?[\s.!]*$/i.test(remark);
        const driver = (t.listAssignedTo || [t.assignedTo]).filter(Boolean).map(a => a.lastName + ' ' + (a.firstName || '')).join(', ');
        const link = 'https://app.hubex.ru/alcity-stroy/tasks/' + id;
        const problemsText = bad.join('; ') + (remarkReal ? (bad.length ? '; ' : '') + remark : '');
        const row = [new Date(), driver, c.plate, odo, bad.length + (remarkReal && !bad.length ? 1 : 0)]
          .concat(names.map(n => state[n] === 'ok' ? 'ОК' : (state[n] === 'bad' ? 'НЕТ' : '')))
          .concat([problemsText, link]);
        journal_().appendRow(row);
        updateMileage_(c.plate, odo, assetID);
        if (bad.length || remarkReal) {
          MailApp.sendEmail(EMAIL, 'Осмотр: замечания — ' + c.plate,
            'Госномер: ' + c.plate + ' (' + c.model + ')\nИсполнитель: ' + driver + '\nПробег: ' + odo + ' км\n\n' +
            (bad.length ? 'Не в порядке: ' + bad.join(', ') + '\n' : '') + (remarkReal ? 'Замечания: ' + remark + '\n' : '') + '\nЗаявка: ' + link);
        }
        props.setProperty('SYNC_' + id, '1');
      });
    } catch (e) { errs.push(c.plate + ': ' + (e.message || e)); }
  });
  if (errs.length) MailApp.sendEmail(EMAIL, 'Синхронизация осмотров HubEx: ошибки', errs.join('\n'));
}

// ====== ВСПОМОГАТЕЛЬНОЕ ======
// Лист «Не выезжало» в журнале (отдельно, чтобы не искажать отчёты по пробегу).
function skipLog_() {
  const ss = journal_().getParent();
  let sh = ss.getSheetByName('Не выезжало');
  if (!sh) { sh = ss.insertSheet('Не выезжало'); sh.appendRow(['Дата', 'Водитель', 'Госномер', 'Статус', 'Заявка']); sh.setFrozenRows(1); }
  return sh;
}
function itemNames_() { return CHECK.reduce((a, g) => a.concat(g[1]), []); }
function header_() { return ['Дата', 'Водитель', 'Госномер', 'Пробег, км', 'Замечаний'].concat(itemNames_()).concat(['Описание замечаний', 'Папка с фото']); }

function rootFolder_() {
  const it = DriveApp.getFoldersByName(ROOT_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(ROOT_FOLDER);
}
function sub_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function saveImg_(folder, name, dataUrl) {
  const m = String(dataUrl).match(/^data:(.*?);base64,(.*)$/);
  if (!m) throw new Error('Неверный формат фото');
  folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name));
}
function journal_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id).getSheets()[0]; } catch (e) {} }
  const ss = SpreadsheetApp.create('Осмотры авто — журнал');
  p.setProperty('SHEET_ID', ss.getId());
  DriveApp.getFileById(ss.getId()).moveTo(rootFolder_());
  const sh = ss.getSheets()[0];
  sh.setName('Осмотры');
  sh.appendRow(header_());
  sh.setFrozenRows(1);
  return sh;
}

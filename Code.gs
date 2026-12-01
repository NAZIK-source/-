// ====== НАСТРОЙКИ ======
const EMAIL = 'N_A_Z_I_K@mail.ru';   // куда слать отчёты
const ACCESS_CODE = '';                  // например '2468'. Пусто = без кода
const NOTIFY_ON_PROBLEMS = true;         // сразу письмо, если есть замечания
const ROOT_FOLDER = 'Осмотры авто';      // папка на Google Диске
const TZ = 'Asia/Almaty';

// HubEx
const HUBEX_ENABLED = true;
const HUBEX_API = 'https://api.hubex.ru/fsm';
const HUBEX_TASK_TYPE_ID = 0;  // ВПИШИТЕ: ID типа заявки (запустите hubexShowIds и посмотрите журнал)
const HUBEX_COMPANY_ID = 0;    // 0 = не указывать компанию-заказчика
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
  try { out = submitReport(JSON.parse(e.postData.contents)); }
  catch (err) { out = { ok: false, error: String(err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function submitReport(d) {
  if (ACCESS_CODE && d.code !== ACCESS_CODE) throw new Error('Неверный код доступа');
  if (!d.driver || !d.plate || !d.odo) throw new Error('Не заполнены данные');
  if (!d.photos || !d.photos.front || !d.photos.back || !d.photos.odo) throw new Error('Нет всех 3 фото');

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
  const task = hubex_('post', '/WORK/Tasks', body);

  [['1_front.jpg', d.photos.front], ['2_back.jpg', d.photos.back],
   ['3_odometer.jpg', d.photos.odo], ['4_signature.png', d.sign]].forEach(f => {
    if (!f[1]) return;
    const m = String(f[1]).match(/^data:(.*?);base64,(.*)$/);
    if (!m) return;
    hubex_('post', '/WORK/TaskAttachments/upload/fromBody',
      { taskID: task.id, fileName: f[0], contentType: m[1], file: m[2] });
  });
  fillChecklist_(task.id, d, names);   // чек-лист в заявке (после фото, чтобы их не потерять при ошибке)
  return task.number;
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
    if (!it) return;
    upd.push({ id: Number(k), isChecked: it.s === 'ok', value: it.s === 'bad' ? String(it.c || 'Замечание') : '' });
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
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendMonthlyReport')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendMonthlyReport').timeBased().onMonthDay(1).atHour(8).create();
}

// ====== ВСПОМОГАТЕЛЬНОЕ ======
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

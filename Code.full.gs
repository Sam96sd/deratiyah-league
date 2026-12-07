/**
 * دوري ديرعطية: مخزن النتائج.
 * كلمة السر: Project Settings > Script properties > ADMIN_PASSWORD
 * SCORES  = النتائج الحالية JSON: { "m1": {hs:5, as:4}, "m13": {h:"الشباب", a:"فليطة", hs:2, as:2, hp:4, ap:3} }  (hp/ap = ركلات الترجيح)
 * BACKUP  = نسخة النتائج قبل آخر «مسح الكل» أو «استرجاع»: { t: وقت, s: النتائج }
 * SHEET_ID = جدول السجل (ينشئه setup مرة واحدة)
 */
function props_() { return PropertiesService.getScriptProperties(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function read_() { try { return JSON.parse(props_().getProperty('SCORES') || '{}'); } catch (e) { return {}; } }
function backup_() { try { return JSON.parse(props_().getProperty('BACKUP') || 'null'); } catch (e) { return null; } }
function hasData_(s) { return Object.keys(s).length > 0; }

// SHEET-BEGIN
/** تُشغَّل مرة واحدة من المحرر (Run > setup): تنشئ جدول السجل وتطلب الصلاحية. */
function setup() {
  var p = props_(), id = p.getProperty('SHEET_ID'), ss;
  if (id) { ss = SpreadsheetApp.openById(id); }
  else {
    ss = SpreadsheetApp.create('سجل نتائج دوري ديرعطية');
    p.setProperty('SHEET_ID', ss.getId());
    var sh = ss.getSheets()[0];
    sh.setName('السجل');
    sh.appendRow(['الوقت', 'العملية', 'المباراة', 'النتيجة', 'نسخة كاملة من النتائج (JSON)']);
    sh.setFrozenRows(1);
    sh.setRightToLeft(true);
  }
  Logger.log(ss.getUrl());
}
function log_(action, label, result, snapshot) {
  try {
    var sid = props_().getProperty('SHEET_ID');
    if (!sid) return;
    SpreadsheetApp.openById(sid).getSheets()[0].appendRow([new Date(), action, label || '', result || '', JSON.stringify(snapshot)]);
  } catch (e) { /* السجل لا يوقف الحفظ */ }
}
// SHEET-END

function doGet() { return out_({ ok: true, scores: read_() }); }

function doPost(e) {
  var b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad_request' }); }
  var pw = props_().getProperty('ADMIN_PASSWORD');
  if (!pw) return out_({ ok: false, error: 'no_password_set' });
  if (typeof b.password !== 'string' || b.password !== pw) { Utilities.sleep(1500); return out_({ ok: false, error: 'bad_password' }); }
  if (b.action === 'check') return out_({ ok: true, scores: read_() });

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var s = read_();

    if (b.action === 'clear_all') {
      if (hasData_(s)) props_().setProperty('BACKUP', JSON.stringify({ t: new Date().toISOString(), s: s }));
      props_().setProperty('SCORES', '{}');
      log_('مسح كل النتائج', '', '', s);
      return out_({ ok: true, scores: {} });
    }

    if (b.action === 'restore') {
      var bk = backup_();
      if (!bk || !bk.s || !hasData_(bk.s)) return out_({ ok: false, error: 'no_backup' });
      props_().setProperty('SCORES', JSON.stringify(bk.s));
      // الحالة الحالية تصبح هي النسخة الاحتياطية، فيمكن التراجع عن الاسترجاع بضغطه مرة ثانية
      if (hasData_(s)) props_().setProperty('BACKUP', JSON.stringify({ t: new Date().toISOString(), s: s }));
      log_('استرجاع نسخة', '', bk.t, bk.s);
      return out_({ ok: true, scores: bk.s, restoredFrom: bk.t });
    }

    if (b.action !== 'save' || !/^m\d{1,3}$/.test(String(b.id))) return out_({ ok: false, error: 'bad_request' });
    var num = function (v) { return (v === null || v === '' || v === undefined) ? null : Number(v); };
    var okNum = function (n) { return n === null || (Number.isInteger(n) && n >= 0 && n <= 99); };
    var hs = num(b.hs), as = num(b.as);
    if (!okNum(hs) || !okNum(as) || ((hs === null) !== (as === null))) return out_({ ok: false, error: 'bad_score' });
    var hp = num(b.hp), ap = num(b.ap);
    if (!okNum(hp) || !okNum(ap) || ((hp === null) !== (ap === null))) return out_({ ok: false, error: 'bad_pens' });
    if (hp !== null && (hs === null || hs !== as || hp === ap)) return out_({ ok: false, error: 'bad_pens' });
    var name = function (v) { return (typeof v === 'string' && v.length > 0 && v.length <= 40) ? v : null; };
    var h = name(b.h), a = name(b.a);

    var rec = {};
    if (hs !== null) { rec.hs = hs; rec.as = as; }
    if (hp !== null) { rec.hp = hp; rec.ap = ap; }
    if (h) rec.h = h;
    if (a) rec.a = a;
    if (Object.keys(rec).length) s[b.id] = rec; else delete s[b.id];
    props_().setProperty('SCORES', JSON.stringify(s));
    var label = (typeof b.label === 'string') ? b.label.slice(0, 120) : String(b.id);
    var res = hs === null ? '' : (hs + ' - ' + as + (hp !== null ? ' (ترجيح ' + hp + ' - ' + ap + ')' : ''));
    log_(hs === null ? 'مسح نتيجة / تعديل فرق' : 'حفظ نتيجة', label, res, s);
    return out_({ ok: true, scores: s });
  } finally { lock.releaseLock(); }
}

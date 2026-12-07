/**
 * دوري ديرعطية: مخزن النتائج.
 * كلمة السر تُحفظ في: Project Settings > Script properties > ADMIN_PASSWORD
 * النتائج تُحفظ في الخاصية SCORES بصيغة JSON: { "m1": {hs:5, as:4}, "m13": {h:"الشباب", a:"فليطة", hs:2, as:2, hp:4, ap:3} }  (hp/ap = ركلات الترجيح)
 */
function props_() { return PropertiesService.getScriptProperties(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function read_() { try { return JSON.parse(props_().getProperty('SCORES') || '{}'); } catch (e) { return {}; } }

function doGet() { return out_({ ok: true, scores: read_() }); }

function doPost(e) {
  var b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad_request' }); }
  var pw = props_().getProperty('ADMIN_PASSWORD');
  if (!pw) return out_({ ok: false, error: 'no_password_set' });
  if (typeof b.password !== 'string' || b.password !== pw) { Utilities.sleep(1500); return out_({ ok: false, error: 'bad_password' }); }
  if (b.action === 'check') return out_({ ok: true, scores: read_() });
  if (b.action === 'clear_all') {
    var l = LockService.getScriptLock();
    l.waitLock(10000);
    try { props_().setProperty('SCORES', '{}'); return out_({ ok: true, scores: {} }); } finally { l.releaseLock(); }
  }
  if (b.action !== 'save' || !/^m\d{1,3}$/.test(String(b.id))) return out_({ ok: false, error: 'bad_request' });

  var num = function (v) { return (v === null || v === '' || v === undefined) ? null : Number(v); };
  var hs = num(b.hs), as = num(b.as);
  var okNum = function (n) { return n === null || (Number.isInteger(n) && n >= 0 && n <= 99); };
  if (!okNum(hs) || !okNum(as) || ((hs === null) !== (as === null))) return out_({ ok: false, error: 'bad_score' });
  var hp = num(b.hp), ap = num(b.ap);
  if (!okNum(hp) || !okNum(ap) || ((hp === null) !== (ap === null))) return out_({ ok: false, error: 'bad_pens' });
  if (hp !== null && (hs === null || hs !== as || hp === ap)) return out_({ ok: false, error: 'bad_pens' });
  var name = function (v) { return (typeof v === 'string' && v.length > 0 && v.length <= 40) ? v : null; };
  var h = name(b.h), a = name(b.a);

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var s = read_();
    var rec = {};
    if (hs !== null) { rec.hs = hs; rec.as = as; }
    if (hp !== null) { rec.hp = hp; rec.ap = ap; }
    if (h) rec.h = h;
    if (a) rec.a = a;
    if (Object.keys(rec).length) s[b.id] = rec; else delete s[b.id];
    props_().setProperty('SCORES', JSON.stringify(s));
    return out_({ ok: true, scores: s });
  } finally { lock.releaseLock(); }
}

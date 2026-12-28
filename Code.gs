/**
 * دوري ديرعطية: مخزن النتائج.
 * كلمة السر: Project Settings > Script properties > ADMIN_PASSWORD
 * SCORES  = النتائج الحالية JSON: { "m1": {hs:5, as:4}, "m13": {h:"الشباب", a:"فليطة", hs:2, as:2, hp:4, ap:3} }  (hp/ap = ركلات الترجيح)
 * BACKUP  = نسخة النتائج قبل آخر «مسح الكل» أو «استرجاع»: { t: وقت, s: النتائج }
 * LOG_0..LOG_99 = سجل آخر 100 عملية (حلقة)، LOG_N = عدّاد. كل سطر: { n, t, act, label, res, s }
 * بطاقات اللاعبين: hc/ac = قائمة [اسم اللاعب, النوع] للفريق الأول/الثاني. النوع: y صفراء، yy صفراوان في المباراة = حمراء واحدة، r حمراء مباشرة.
 *   hy/hr/ay/ar = المجاميع وتُحسب من القائمتين (yy تُحسب حمراء واحدة ولا تُحسب صفراء).
 *   s = النتائج بعد العملية (وفي «مسح كل النتائج»: النتائج قبل المسح)
 * لا تستعمل أي خدمة تحتاج صلاحية (Sheets/Drive/Mail/UrlFetch): الحساب يحجبها.
 */
function props_() { return PropertiesService.getScriptProperties(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function read_() { try { return JSON.parse(props_().getProperty('SCORES') || '{}'); } catch (e) { return {}; } }
function backup_() { try { return JSON.parse(props_().getProperty('BACKUP') || 'null'); } catch (e) { return null; } }
function hasData_(s) { return Object.keys(s).length > 0; }
function addLog_(act, label, res, s) {
  var p = props_(), n = Number(p.getProperty('LOG_N') || 0);
  try {
    p.setProperty('LOG_' + (n % 100), JSON.stringify({ n: n, t: new Date().toISOString(), act: act, label: label || '', res: res || '', s: s }));
    p.setProperty('LOG_N', String(n + 1));
  } catch (e) {}
}
function getLog_() {
  var all = props_().getProperties(), list = [];
  for (var k in all) { if (/^LOG_\d+$/.test(k)) { try { list.push(JSON.parse(all[k])); } catch (e) {} } }
  list.sort(function (x, y) { return y.n - x.n; });
  return list;
}

function doGet() { return out_({ ok: true, scores: read_() }); }

function doPost(e) {
  var b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad_request' }); }
  var pw = props_().getProperty('ADMIN_PASSWORD');
  if (!pw) return out_({ ok: false, error: 'no_password_set' });
  // قفل التخمين: 5 محاولات خاطئة توقف الدخول 15 دقيقة (CacheService لا يحتاج صلاحية)
  var cache = CacheService.getScriptCache();
  if (cache.get('LOCK')) return out_({ ok: false, error: 'locked' });
  if (typeof b.password !== 'string' || b.password !== pw) {
    var fails = Number(cache.get('FAILS') || 0) + 1;
    if (fails >= 5) { cache.put('LOCK', '1', 900); cache.remove('FAILS'); return out_({ ok: false, error: 'locked' }); }
    cache.put('FAILS', String(fails), 900);
    Utilities.sleep(1500);
    return out_({ ok: false, error: 'bad_password', left: 5 - fails });
  }
  cache.remove('FAILS');
  if (b.action === 'check') return out_({ ok: true, scores: read_() });
  if (b.action === 'log') {
    return out_({ ok: true, log: getLog_().map(function (e) { return { n: e.n, t: e.t, act: e.act, label: e.label, res: e.res, has: hasData_(e.s || {}) }; }) });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var s = read_();

    if (b.action === 'clear_all') {
      if (hasData_(s)) props_().setProperty('BACKUP', JSON.stringify({ t: new Date().toISOString(), s: s }));
      props_().setProperty('SCORES', '{}');
      addLog_('مسح كل النتائج', '', '', s);
      return out_({ ok: true, scores: {} });
    }

    if (b.action === 'restore') {
      var bk = backup_();
      if (!bk || !bk.s || !hasData_(bk.s)) return out_({ ok: false, error: 'no_backup' });
      props_().setProperty('SCORES', JSON.stringify(bk.s));
      // الحالة الحالية تصبح هي النسخة الاحتياطية، فيمكن التراجع عن الاسترجاع بضغطه مرة ثانية
      if (hasData_(s)) props_().setProperty('BACKUP', JSON.stringify({ t: new Date().toISOString(), s: s }));
      addLog_('استرجاع ما قبل آخر مسح', '', '', bk.s);
      return out_({ ok: true, scores: bk.s, restoredFrom: bk.t });
    }

    if (b.action === 'restore_log') {
      var found = null, list = getLog_();
      for (var i = 0; i < list.length; i++) { if (list[i].n === Number(b.n)) { found = list[i]; break; } }
      if (!found || !found.s || !hasData_(found.s)) return out_({ ok: false, error: 'no_backup' });
      if (hasData_(s)) props_().setProperty('BACKUP', JSON.stringify({ t: new Date().toISOString(), s: s }));
      props_().setProperty('SCORES', JSON.stringify(found.s));
      addLog_('استرجاع حالة من السجل', '', found.t, found.s);
      return out_({ ok: true, scores: found.s });
    }

    if (b.action !== 'save' || !/^m\d{1,3}$/.test(String(b.id))) return out_({ ok: false, error: 'bad_request' });
    var num = function (v) { return (v === null || v === '' || v === undefined) ? null : Number(v); };
    var okNum = function (n) { return n === null || (Number.isInteger(n) && n >= 0 && n <= 99); };
    var hs = num(b.hs), as = num(b.as);
    if (!okNum(hs) || !okNum(as) || ((hs === null) !== (as === null))) return out_({ ok: false, error: 'bad_score' });
    var hp = num(b.hp), ap = num(b.ap);
    if (!okNum(hp) || !okNum(ap) || ((hp === null) !== (ap === null))) return out_({ ok: false, error: 'bad_pens' });
    if (hp !== null && (hs === null || hs !== as || hp === ap)) return out_({ ok: false, error: 'bad_pens' });
    // البطاقات: hy/hr = صفراء/حمراء الفريق الأول، ay/ar = الفريق الثاني
    var cards = {}, ck = ['hy', 'hr', 'ay', 'ar'];
    for (var ci = 0; ci < ck.length; ci++) {
      var cv = num(b[ck[ci]]);
      if (cv !== null && !(Number.isInteger(cv) && cv >= 0 && cv <= 30)) return out_({ ok: false, error: 'bad_cards' });
      if (cv) cards[ck[ci]] = cv;
    }
    // قائمة اللاعبين (إن أُرسلت) هي المرجع، والمجاميع تُحسب منها
    var lists = {};
    if (Array.isArray(b.hc) || Array.isArray(b.ac)) {
      cards = {};
      var sides = [['hc', 'hy', 'hr'], ['ac', 'ay', 'ar']];
      for (var si = 0; si < sides.length; si++) {
        var arr = b[sides[si][0]] || [];
        if (!Array.isArray(arr) || arr.length > 20) return out_({ ok: false, error: 'bad_cards' });
        var clean = [], yel = 0, red = 0;
        for (var pi = 0; pi < arr.length; pi++) {
          var it = arr[pi];
          if (!Array.isArray(it) || typeof it[0] !== 'string' || ['y', 'yy', 'r'].indexOf(it[1]) < 0) return out_({ ok: false, error: 'bad_cards' });
          var pn = it[0].trim();
          if (pn.length > 30) return out_({ ok: false, error: 'bad_cards' });
          clean.push([pn, it[1]]);
          if (it[1] === 'y') yel++; else red++;
        }
        if (clean.length) lists[sides[si][0]] = clean;
        if (yel) cards[sides[si][1]] = yel;
        if (red) cards[sides[si][2]] = red;
      }
    }
    var name = function (v) { return (typeof v === 'string' && v.length > 0 && v.length <= 40) ? v : null; };
    var h = name(b.h), a = name(b.a), w = name(b.w); // w = الفائز بالبطولة (يختاره المنظّم في النهائي)

    var rec = {};
    if (hs !== null) { rec.hs = hs; rec.as = as; }
    if (hp !== null) { rec.hp = hp; rec.ap = ap; }
    for (var k2 in cards) rec[k2] = cards[k2];
    for (var k3 in lists) rec[k3] = lists[k3];
    if (h) rec.h = h;
    if (a) rec.a = a;
    if (w) rec.w = w;
    // aw = الجوائز الفردية بالترتيب: أفضل لاعب في البطولة، أفضل لاعب ناشئ، أفضل حارس، أفضل إداري
    if (Array.isArray(b.aw)) {
      if (b.aw.length !== 4) return out_({ ok: false, error: 'bad_request' });
      var aw = [];
      for (var ai = 0; ai < 4; ai++) {
        if (typeof b.aw[ai] !== 'string' || b.aw[ai].trim().length > 50) return out_({ ok: false, error: 'bad_request' });
        aw.push(b.aw[ai].trim());
      }
      if (aw.join('')) rec.aw = aw;
    }
    if (Object.keys(rec).length) s[b.id] = rec; else delete s[b.id];
    try { props_().setProperty('SCORES', JSON.stringify(s)); } catch (err2) { return out_({ ok: false, error: 'too_big' }); }
    var label = (typeof b.label === 'string') ? b.label.slice(0, 120) : String(b.id);
    var res = hs === null ? '' : (hs + ' - ' + as + (hp !== null ? ' (ترجيح ' + hp + ' - ' + ap + ')' : ''));
    if (Object.keys(cards).length) res += (res ? ' | ' : '') + 'بطاقات: ' + (cards.hy || 0) + ' صفراء و' + (cards.hr || 0) + ' حمراء / ' + (cards.ay || 0) + ' صفراء و' + (cards.ar || 0) + ' حمراء';
    addLog_(hs === null ? 'مسح نتيجة أو تعديل الفريقين' : 'حفظ نتيجة', label, res, s);
    return out_({ ok: true, scores: s });
  } finally { lock.releaseLock(); }
}

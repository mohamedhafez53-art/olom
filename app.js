/* المنصة — الواجهة والتوجيه */
(function () {
  "use strict";

  var CONTENT = window.CONTENT;
  var Core = window.Core;
  var P = CONTENT.platform;
  /* تصفية المحتوى على صف الطالب: لينك الصف ?grade=... أو صف الحساب المسجل */
  var ALL_GRADES = (CONTENT.grades || []).slice();
  function scopeGrade(gid) {
    if (!gid) return;
    var hit = ALL_GRADES.filter(function (g) { return g.id === gid; });
    if (hit.length) CONTENT.grades = hit;
  }
  function unscopeGrade() { CONTENT.grades = ALL_GRADES.slice(); }
  var app = document.getElementById("app");
  var tabbar = document.getElementById("tabbar");
  var state = loadState();
  (function bootGrade() {
    var m = location.search.match(/[?&]grade=([^&]+)/);
    if (m) { scopeGrade(decodeURIComponent(m[1])); return; }
    if (state.session && state.students[state.session] && state.students[state.session].gradeId) {
      scopeGrade(state.students[state.session].gradeId);
    }
  })();
  var pendingResult = null;   // نتيجة امتحان لسه متسلّمة
  var pendingCode = null;     // كود التأكيد (نسخة تجريبية)
  var pendingServerCode = null; // كود التأكيد اللي جاي من السيرفر (وضع تجريبي)
  var pendingSignup = null;
  var yt = { player: null, timer: null, last: 0, lessonId: null, acc: 0, dur: 0 };
  var Cloud = window.Cloud || { enabled: function () { return false; } };
  function sync(fn) { try { if (Cloud.enabled && Cloud.enabled()) fn(Cloud); } catch (e) {} }
  function serverMode() { try { return !!(window.Cloud && Cloud.enabled && Cloud.enabled()); } catch (e) { return false; } }

  /* ============ أدوات ============ */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(Core.STORE_KEY);
      if (!raw) return Core.emptyState();
      var s = JSON.parse(raw);
      s.students = s.students || {}; s.progress = s.progress || {};
      return s;
    } catch (e) { return Core.emptyState(); }
  }
  function save() {
    try { localStorage.setItem(Core.STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }
  function me() { return state.session ? state.students[state.session] : null; }
  function myProgress() {
    if (!state.session) return Core.emptyProgress();
    var p = state.progress[state.session];
    if (!p) { p = state.progress[state.session] = Core.emptyProgress(); }
    return p;
  }
  function toast(msg, kind) {
    var d = document.createElement("div");
    d.className = "note " + (kind || "");
    d.style.cssText = "position:fixed;bottom:86px;right:16px;left:16px;z-index:60;max-width:520px;margin:0 auto;box-shadow:0 10px 30px rgba(0,0,0,.16)";
    d.textContent = msg;
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 3200);
  }
  function fmtDate(iso) {
    try {
      var d = new Date(iso);
      return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long" }) + " — " +
        d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function plural(n, one, few, many) {
    if (n === 1) return one;
    if (n >= 3 && n <= 10) return n + " " + few;
    return n + " " + many;
  }
  function lessonLabel(lesson) {
    var ch = Core.findChapterOfLesson(CONTENT, lesson.id);
    var chs = Core.allChapters(CONTENT);
    var ci = chs.map(function (c) { return c.id; }).indexOf(ch ? ch.id : "");
    var li = ch ? (ch.lessons || []).map(function (l) { return l.id; }).indexOf(lesson.id) : 0;
    return "الدرس " + (li + 1) + " من الفصل " + (ci + 1);
  }
  function ltr(v) {
    return '<span dir="ltr" style="unicode-bidi:isolate;display:inline-block">' + esc(v) + "</span>";
  }
  function pctBadge(p) {
    if (p === null || p === undefined) return '<span class="badge">لم يبدأ</span>';
    var cls = p >= (P.passRate || 70) ? "ok" : (p >= 50 ? "warn" : "bad");
    return '<span class="badge ' + cls + '">' + p + "٪</span>";
  }

  /* ============ التوجيه ============ */
  function route() {
    var hash = location.hash.replace(/^#/, "") || "/home";
    var parts = hash.split("/").filter(Boolean);
    var page = parts[0] || "home";
    stopWatchTimer();
    if (!me() && ["home", "stage", "grade", "subject", "chapters", "chapter", "lesson", "exam", "result", "report", "account", "teacher"].indexOf(page) >= 0) {
      renderAuth("login");
      return;
    }
    switch (page) {
      case "home": renderStages(); break;
      case "stage": renderStageGrades(parts[1]); break;
      case "grade": renderGradeSubjects(parts[1]); break;
      case "subject": renderSubject(parts[1]); break;
      case "chapters": renderChapters(); break;
      case "chapter": renderChapter(parts[1]); break;
      case "lesson": renderLesson(parts[1]); break;
      case "exam": renderExam(parts[1]); break;
      case "result": renderResult(parts[1]); break;
      case "report": renderReport(); break;
      case "account": renderAccount(); break;
      case "teacher": renderTeacher(); break;
      case "login": renderAuth("login"); break;
      case "register": renderAuth("register"); break;
      default: renderHome();
    }
    syncTabs(page);
    window.scrollTo(0, 0);
  }
  function go(path) { location.hash = "#" + path; }
  function syncTabs(page) {
    tabbar.hidden = !me() || page === "login" || page === "register";
    Array.prototype.forEach.call(tabbar.querySelectorAll("a"), function (a) {
      a.classList.toggle("on", a.getAttribute("data-tab") === page);
    });
  }

  /* ============ الدخول والتسجيل ============ */
  function renderAuth(mode) {
    tabbar.hidden = true;
    var body = mode === "register" ? registerForm() : loginForm();
    app.innerHTML =
      '<div class="auth-wrap screen">' +
        '<div class="auth-hero">' +
          '<div class="logo-lg"><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="2.4" fill="#d99b2b"/><ellipse cx="12" cy="12" rx="10" ry="4.3" stroke="#fff" stroke-width="1.3" opacity=".9"/><ellipse cx="12" cy="12" rx="10" ry="4.3" stroke="#fff" stroke-width="1.3" opacity=".9" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.3" stroke="#fff" stroke-width="1.3" opacity=".9" transform="rotate(120 12 12)"/></svg></div>' +
          "<h1>" + esc(P.name) + "</h1>" +
          "<p>" + esc(P.tagline) + "</p>" +
        "</div>" +
        '<div class="card">' + body + "</div>" +
        '<p class="foot">بياناتك محفوظة على جهازك بس في النسخة التجريبية.</p>' +
      "</div>";
    bindAuth(mode);
  }

  function loginForm() {
    return '<div class="tabs"><button class="on" type="button">دخول</button><button type="button" id="toRegister">طالب جديد</button></div>' +
      '<div class="field"><label for="lgPhone">رقم الموبايل</label>' +
      '<input id="lgPhone" class="ltr" inputmode="numeric" placeholder="01xxxxxxxxx" autocomplete="tel"></div>' +
      '<div class="field"><label for="lgPin">الرقم السري (PIN)</label>' +
      '<input id="lgPin" class="ltr" type="password" inputmode="numeric" maxlength="6" placeholder="••••"></div>' +
      '<div id="lgErr"></div>' +
      '<button class="btn" id="lgBtn" type="button">دخول</button>' +
      '<p class="sub" style="margin:12px 0 0">أول مرة؟ اضغط «طالب جديد» وسجّل في دقيقة.</p>';
  }

  function registerForm() {
    var opts = CONTENT.grades.map(function (g) {
      return '<option value="' + esc(g.id) + '">' + esc(g.name) + " — " + esc(g.term) + "</option>";
    }).join("");
    return '<div class="tabs"><button type="button" id="toLogin">دخول</button><button class="on" type="button">طالب جديد</button></div>' +
      '<div class="field"><label for="rgName">اسم الطالب</label><input id="rgName" placeholder="الاسم زي ما هو في المدرسة"></div>' +
      '<div class="field"><label for="rgPhone">موبايل الطالب</label><input id="rgPhone" class="ltr" inputmode="numeric" placeholder="01xxxxxxxxx"><div class="hint">هيتأكد بكود أوتوماتيك.</div></div>' +
      '<div class="field"><label for="rgParent">موبايل ولي الأمر (إجباري)</label><input id="rgParent" class="ltr" inputmode="numeric" placeholder="01xxxxxxxxx"><div class="hint">عليه بيتبعت تقرير المستوى.</div></div>' +
      '<div class="field"><label for="rgGrade">الصف والمادة</label><select id="rgGrade">' + opts + "</select></div>" +
      '<div class="field"><label for="rgPin">اختار رقم سري (4–6 أرقام)</label><input id="rgPin" class="ltr" type="password" inputmode="numeric" maxlength="6" placeholder="••••"><div class="hint">بترجع بيه للدخول في أي وقت.</div></div>' +
      '<div id="rgErr"></div>' +
      '<button class="btn" id="rgBtn" type="button">التالي: تأكيد الموبايل</button>';
  }

  function bindAuth(mode) {
    var toReg = document.getElementById("toRegister");
    if (toReg) toReg.onclick = function () { go("/register"); };
    var toLg = document.getElementById("toLogin");
    if (toLg) toLg.onclick = function () { go("/login"); };

    if (mode === "login") {
      document.getElementById("lgBtn").onclick = function () {
        var phone = Core.normalizePhone(document.getElementById("lgPhone").value);
        var pin = document.getElementById("lgPin").value.trim();
        if (serverMode()) {
          Cloud.login(phone, pin).then(function (res) {
            if (!res || res.error || !res.token) {
              var code = (res && res.data && res.data.error) || "";
              if (code === "not_registered") return showErr("lgErr", "هذا الرقم غير مسجل. اضغط «طالب جديد».");
              return showErr("lgErr", "الرقم السري غلط.");
            }
            var stu = res.student || {};
            state.students[phone] = state.students[phone] || {
              phone: phone, name: stu.name || "طالب", parentPhone: stu.parentPhone || "",
              gradeId: stu.gradeId || CONTENT.grades[0].id, pinHash: Core.hash(pin),
              createdAt: stu.createdAt || new Date().toISOString(), verifiedAt: new Date().toISOString()
            };
            state.progress[phone] = state.progress[phone] || Core.emptyProgress();
            state.session = phone; save();
            scopeGrade(state.students[phone].gradeId);
            go("/home");
          });
          return;
        }
        var st = state.students[phone];
        if (!st) return showErr("lgErr", "هذا الرقم غير مسجل. اضغط «طالب جديد».");
        if (st.pinHash !== Core.hash(pin)) return showErr("lgErr", "الرقم السري غلط.");
        state.session = phone; save();
        scopeGrade(state.students[phone].gradeId);
        go("/home");
      };
    } else {
      document.getElementById("rgBtn").onclick = function () {
        var name = document.getElementById("rgName").value.trim();
        var phone = Core.normalizePhone(document.getElementById("rgPhone").value);
        var parent = Core.normalizePhone(document.getElementById("rgParent").value);
        var gradeId = document.getElementById("rgGrade").value;
        var pin = document.getElementById("rgPin").value.trim();
        if (name.length < 3) return showErr("rgErr", "اكتب اسم الطالب كامل.");
        if (!Core.isValidMobile(phone)) return showErr("rgErr", "رقم الهاتف غير صحيح (١١ رقمًا يبدأ بـ 010 أو 011 أو 012 أو 015).");
        if (!Core.isValidMobile(parent)) return showErr("rgErr", "رقم ولي الأمر مطلوب ويكون موبايل صحيح.");
        if (parent === phone) return showErr("rgErr", "رقم ولي الأمر لازم يكون مختلف عن رقم الطالب.");
        if (!/^\d{4,6}$/.test(pin)) return showErr("rgErr", "الرقم السري 4 لـ 6 أرقام.");
        if (state.students[phone]) return showErr("rgErr", "هذا الرقم مسجل بالفعل — ادخل به من صفحة الدخول.");
        var btn = document.getElementById("rgBtn");
        pendingSignup = { name: name, phone: phone, parentPhone: parent, gradeId: gradeId, pinHash: Core.hash(pin), pin: pin };
        if (serverMode()) {
          btn.disabled = true;
          Cloud.register({ name: name, phone: phone, parentPhone: parent, gradeId: gradeId, pin: pin }).then(function (res) {
            btn.disabled = false;
            if (!res || res.error) {
              var code = (res && res.data && res.data.error) || "";
              if (code === "already_registered") return showErr("rgErr", "هذا الرقم مسجل بالفعل — ادخل به من صفحة الدخول.");
              return showErr("rgErr", "تعذر التسجيل الآن — تحقق من الاتصال وحاول مرة أخرى.");
            }
            pendingServerCode = res.code || null;
            renderVerify();
          });
          return;
        }
        pendingCode = Core.makeCode();
        renderVerify();
      };
    }
  }

  function showErr(id, msg) {
    var d = document.getElementById(id);
    if (d) d.innerHTML = '<div class="note bad">' + esc(msg) + "</div>";
  }

  function finishSignup(s) {
    state.students[s.phone] = {
      phone: s.phone, name: s.name, parentPhone: s.parentPhone, gradeId: s.gradeId,
      pinHash: s.pinHash, createdAt: new Date().toISOString(), verifiedAt: new Date().toISOString()
    };
    state.progress[s.phone] = state.progress[s.phone] || Core.emptyProgress();
    state.progress[s.phone].startedAt = state.progress[s.phone].startedAt || new Date().toISOString();
    state.session = s.phone; save();
    pendingSignup = { pin: s.pin };
    pendingCode = null; pendingServerCode = null;
    toast("تم التسجيل — أهلاً بيك", "ok");
    go("/home");
  }

  function renderVerify() {
    tabbar.hidden = true;
    var codeNote = pendingServerCode
      ? '<div class="note gold"><b>نسخة تجريبية:</b> خدمة الرسائل غير موصولة بعد، لذلك يظهر الكود هنا. الكود: <b style="letter-spacing:2px">' + pendingServerCode + "</b></div>"
      : (pendingCode && !serverMode()
          ? '<div class="note gold"><b>وضع الاختبار المحلي:</b> مفيش سيرفر، فالكود بيظهر هنا. الكود: <b style="letter-spacing:2px">' + pendingCode + "</b></div>"
          : '<div class="note"><b>تحقق من هاتفك:</b> يصل الكود في رسالة إلى الرقم أعلاه.</div>');
    app.innerHTML =
      '<div class="auth-wrap screen">' +
        '<h1>تأكيد موبايل الطالب</h1>' +
        '<p class="sub">بعتنالك كود من 6 أرقام على ' + ltr(Core.formatPhone(pendingSignup.phone)) + "</p>" +
        '<div class="card">' +
          codeNote +
          '<div class="field"><label for="vCode">اكتب الكود</label><input id="vCode" class="code-input ltr" inputmode="numeric" maxlength="6" placeholder="______"></div>' +
          '<div id="vErr"></div>' +
          '<button class="btn" id="vBtn" type="button">تأكيد</button>' +
          '<div class="btn-row" style="margin-top:10px">' +
            '<button class="btn ghost sm" id="vAgain" type="button">كود جديد</button>' +
            '<button class="btn ghost sm" id="vBack" type="button">تعديل البيانات</button>' +
          "</div>" +
        "</div>" +
        '<p class="foot">عند توصيل خدمة الرسائل سيصل الكود على الهاتف ولن يظهر على الشاشة.</p>' +
      "</div>";
    document.getElementById("vBtn").onclick = function () {
      var v = document.getElementById("vCode").value.trim();
      var s = pendingSignup;
      var btn = document.getElementById("vBtn");
      if (serverMode()) {
        btn.disabled = true;
        Cloud.verify(s.phone, v).then(function (res) {
          btn.disabled = false;
          if (!res || res.error || !res.token) {
            var code = (res && res.data && res.data.error) || "";
            if (code === "bad_code") return showErr("vErr", "الكود غلط، جرب تاني.");
            if (code === "code_expired") return showErr("vErr", "انتهت صلاحية الكود — اضغط «كود جديد».");
            return showErr("vErr", "تعذر تأكيد الهاتف الآن — حاول مرة أخرى.");
          }
          finishSignup(s);
        });
        return;
      }
      if (v !== pendingCode) return showErr("vErr", "الكود غلط، جرب تاني.");
      finishSignup(s);
    };
    document.getElementById("vAgain").onclick = function () {
      if (serverMode()) {
        var s2 = pendingSignup;
        Cloud.register({ name: s2.name, phone: s2.phone, parentPhone: s2.parentPhone, gradeId: s2.gradeId, pin: s2.pin }).then(function (res) {
          if (!res || res.error) return showErr("vErr", "تعذر إرسال كود جديد الآن — حاول مرة أخرى.");
          pendingServerCode = res.code || null;
          renderVerify();
          toast("بعتنالك كود جديد", "ok");
        });
        return;
      }
      pendingCode = Core.makeCode(); renderVerify();
    };
    document.getElementById("vBack").onclick = function () { go("/register"); };
  }

  /* ============ الرئيسية ============ */
  function renderHome() {
    var st = me();
    var prog = myProgress();
    var ov = Core.overall(prog, CONTENT);
    var chs = Core.chaptersState(prog, CONTENT);
    var next = Core.nextLesson(prog, CONTENT);
    var weak = Core.weakLessons(prog, CONTENT);
    var currentChapter = next ? next.chapter : null;

    var html = '<div class="screen">';
    html += '<div class="row between" style="margin-bottom:10px">' +
      '<div class="grow"><h1 style="margin-bottom:2px">أهلاً ' + esc(st.name.split(" ")[0]) + "</h1>" +
      '<p class="sub" style="margin:0">' + esc(P.name) + "</p></div></div>";

    html += '<div class="stats">' +
      '<div class="stat"><div class="v">' + ov.pct + "٪</div><div class=\"k\">خلصت من المنهج</div></div>" +
      '<div class="stat"><div class="v">' + (ov.avg === null ? "—" : ov.avg + "٪") + '</div><div class="k">متوسط الدرجات الرسمية</div></div>' +
      '<div class="stat"><div class="v">' + Core.watchMinutes(prog) + '</div><div class="k">دقيقة مشاهدة</div></div>' +
      "</div>";

    if (next) {
      html += '<div class="card" style="margin-top:14px">' +
        '<div class="row between" style="margin-bottom:6px">' +
          '<span class="badge gold">كمل من هنا</span>' +
          '<span class="sub" style="margin:0">' + esc(next.chapter.name) + "</span>" +
        "</div>" +
        '<h3 style="font-size:17px">' + esc(next.lesson.name) + "</h3>" +
        '<p class="sub" style="margin-bottom:12px">' +
          (next.state.watchedPct ? "شاهدت " + next.state.watchedPct + "٪ من الفيديو" : "لم يُفتح الفيديو بعد") +
        "</p>" +
        '<button class="btn accent" type="button" data-go="/lesson/' + esc(next.lesson.id) + '">افتح الدرس</button>' +
      "</div>";
    } else {
      html += '<div class="note ok" style="margin-top:14px">أتممت كل الدروس المتاحة في الفصل الدراسي الأول. أحسنت 👏</div>';
    }

    if (weak.length) {
      html += '<h2>محتاج تراجع</h2><div class="list">';
      weak.slice(0, 3).forEach(function (w) {
        html += '<div class="item"><span class="num gold">!</span><div class="grow">' +
          '<div class="t">' + esc(w.lesson.name) + "</div>" +
          '<div class="m">' + esc(w.chapter.name) + " — الدرجة الرسمية " + w.pct + "٪</div>" +
          '</div><button class="btn ghost sm" type="button" data-go="/lesson/' + esc(w.lesson.id) + '">راجع</button></div>';
      });
      html += "</div>";
    }

    html += '<h2>الفصول</h2><div class="list">';
    chs.slice(0, 4).forEach(function (c, i) {
      html += chapterItem(c, i);
    });
    html += "</div>";
    if (chs.length > 4) {
      html += '<button class="btn ghost" style="margin-top:12px" type="button" data-go="/chapters">كل الفصول (' + chs.length + ")</button>";
    }

    html += '<div class="card" style="margin-top:16px">' +
      '<div class="row between"><div class="grow"><h3>تقرير ولي الأمر</h3>' +
      '<p class="sub" style="margin:0">درجات، نقاط ضعف، وقت المشاهدة، وتوصية بالمراجعة.</p></div>' +
      '<button class="btn sm" type="button" data-go="/report">افتح</button></div></div>';

    html += "</div>";
    app.innerHTML = html;
    bindGo();
  }

  function chapterItem(c, i) {
    var locked = !c.unlocked;
    var numCls = locked ? "" : (c.avg !== null && c.avg >= (P.passRate || 70) ? "ok" : "gold");
    var status = locked
      ? '<span class="badge">مقفول</span>'
      : (c.avg === null ? '<span class="badge">لم يبدأ بعد</span>' : pctBadge(c.avg));
    return '<div class="item ' + (locked ? "locked" : "") + '" data-go="' + (locked ? "" : "/chapter/" + esc(c.id)) + '">' +
      '<span class="num ' + numCls + '">' + (i + 1) + "</span>" +
      '<div class="grow"><div class="t">' + esc(c.name) + "</div>" +
      '<div class="m">' + c.done + " من " + c.total + " دروس" + (locked ? " — يُفتح بعد الفصل السابق" : "") + "</div></div>" +
      '<div class="row" style="gap:8px">' + status + '<span class="go">›</span></div></div>';
  }


  /* ============ التنقّل: مرحلة ← صف ← مادة ============ */
  function blocks() { return (CONTENT.grades || []); }
  function stageOf(g) {
    var t = (g.grade || g.name || "");
    if (t.indexOf("الإعدادي") >= 0 || t.indexOf("اعدادي") >= 0) return "prep";
    return "primary";
  }
  var STAGES = [
    { key: "primary", name: "الابتدائي", sub: "من الصف الثاني إلى السادس" },
    { key: "prep", name: "الإعدادي", sub: "من الصف الأول إلى الثالث" }
  ];
  function stageName(k) { return k === "prep" ? "الإعدادي" : "الابتدائي"; }
  function gradesOf(k) { return blocks().filter(function (g) { return stageOf(g) === k; }); }
  function subjectsOf(gid) {
    var seen = {}, out = [];
    blocks().forEach(function (g) {
      if (g.id !== gid) return;
      var s = g.subject || "—";
      if (!seen[s]) { seen[s] = 1; out.push(s); }
    });
    return out;
  }
  function blockFor(gid, subject) {
    var hit = null;
    blocks().forEach(function (g) { if (g.id === gid && (!subject || g.subject === subject)) hit = g; });
    return hit;
  }
  function gradeLabel(g) { return (g.grade || g.name || "").replace("الصف ", ""); }

  function renderStages() {
    var prog = myProgress();
    var html = '<div class="screen"><h1>المنصة</h1>' +
      '<p class="sub">' + esc(P.name) + '</p>' +
      '<div class="note">اختار المرحلة الأول.</div>';
    STAGES.forEach(function (s) {
      var n = gradesOf(s.key).length;
      html += '<div class="item" data-go="/stage/' + s.key + '">' +
        '<span class="num gold">' + (s.key === "prep" ? "إ" : "ب") + '</span>' +
        '<div class="grow"><div class="t">' + esc(s.name) + '</div>' +
        '<div class="m">' + esc(s.sub) + (n ? " · " + n + " صف متاح" : " · قريبًا") + '</div></div>' +
        '<span class="go">›</span></div>';
    });
    html += "</div>";
    app.innerHTML = html;
    bindGo();
  }

  function renderStageGrades(key) {
    var gs = gradesOf(key);
    var html = '<div class="screen">' +
      '<a href="#/home" class="sub" style="display:inline-block;margin-bottom:6px">‹ المراحل</a>' +
      '<h1>' + esc(stageName(key)) + '</h1>' +
      '<p class="sub">اختار الصف.</p><div class="list">';
    if (!gs.length) {
      html += '<div class="note">مفيش صفوف منشورة في المرحلة دي لحد الآن.</div>';
    }
    gs.forEach(function (g) {
      var subs = subjectsOf(g.id);
      html += '<div class="item" data-go="/grade/' + esc(g.id) + '">' +
        '<span class="num">' + esc(gradeLabel(g).replace("الابتدائي", "").replace("الإعدادي", "").trim()) + '</span>' +
        '<div class="grow"><div class="t">' + esc(gradeLabel(g)) + '</div>' +
        '<div class="m">' + esc(subs.join(" · ") || "—") + " · " + esc(g.term || "") + '</div></div>' +
        '<span class="go">›</span></div>';
    });
    html += "</div></div>";
    app.innerHTML = html;
    bindGo();
  }

  function renderGradeSubjects(gid) {
    var g = blockFor(gid);
    if (!g) return go("/home");
    var subs = subjectsOf(gid);
    var html = '<div class="screen">' +
      '<a href="#/stage/' + stageOf(g) + '" class="sub" style="display:inline-block;margin-bottom:6px">‹ ' + esc(stageName(stageOf(g))) + '</a>' +
      '<h1>' + esc(gradeLabel(g)) + '</h1>' +
      '<p class="sub">اختار المادة.</p><div class="list">';
    subs.forEach(function (s) {
      var b = blockFor(gid, s);
      var lessons = (b.chapters || []).reduce(function (a, c) { return a + (c.lessons || []).length; }, 0);
      var exams = (b.chapters || []).reduce(function (a, c) {
        return a + (c.lessons || []).filter(function (l) { return l.exam; }).length;
      }, 0);
      var sub = lessons ? lessons + " درسًا · امتحان بعد كل درس" : (exams ? "امتحانات ترم" : "قريبًا");
      html += '<div class="item" data-go="/subject/' + esc(b.id) + '">' +
        '<span class="num gold">' + (s === "الرياضيات" ? "ر" : "ع") + '</span>' +
        '<div class="grow"><div class="t">' + esc(s) + '</div>' +
        '<div class="m">' + esc(sub) + '</div></div>' +
        '<span class="go">›</span></div>';
    });
    html += "</div></div>";
    app.innerHTML = html;
    bindGo();
  }


  function renderSubject(blockId) {
    var b = blockFor(blockId);
    if (!b) return go("/home");
    var prog = myProgress();
    var sub = { platform: CONTENT.platform, grades: [b] };
    var chs = Core.chaptersState(prog, sub);
    var html = '<div class="screen">' +
      '<a href="#/grade/' + esc(b.id) + '" class="sub" style="display:inline-block;margin-bottom:6px">‹ ' + esc(gradeLabel(b)) + '</a>' +
      '<h1>' + esc(b.subject) + '</h1>' +
      '<p class="sub">' + esc(b.grade) + " · " + esc(b.term || "") + '</p>' +
      '<div class="note">يُفتح الفصل عند الحصول على <b>' + (P.passRate || 70) + '٪</b> أو أكثر في امتحانات الفصل السابق. الدرجة الرسمية هي المحاولة الأولى.</div>' +
      '<div class="list">';
    chs.forEach(function (c, i) {
      if (!c.unlocked) {
        html += '<div class="item locked"><span class="num">' + (i + 1) + '</span><div class="grow">' +
          '<div class="t">' + esc(c.name) + '</div>' +
          '<div class="m">يتفتح بعد امتحانات «' + esc(chs[i - 1] ? chs[i - 1].name : "") + '» بمتوسط ' + (P.passRate || 70) + '٪</div></div>' +
          '<span class="badge">مقفول</span></div>';
      } else {
        html += chapterItem(c, i);
      }
    });
    html += "</div></div>";
    app.innerHTML = html;
    bindGo();
  }

  /* ============ الفصول ============ */
  function renderChapters() {
    var prog = myProgress();
    var chs = Core.chaptersState(prog, CONTENT);
    var html = '<div class="screen"><h1>الفصول</h1>' +
      '<p class="sub">' + esc(P.name) + " — " + esc(CONTENT.grades[0].name) + " " + esc(CONTENT.grades[0].term) + "</p>" +
      '<div class="note">يُفتح الفصل عند الحصول على <b>' + (P.passRate || 70) + "٪</b> أو أكثر في امتحانات الفصل السابق. الدرجة الرسمية هي المحاولة الأولى، والإعادة تدريب لا تغيّرها.</div>" +
      '<div class="list">';
    chs.forEach(function (c, i) {
      if (!c.unlocked) {
        html += '<div class="item locked"><span class="num">' + (i + 1) + "</span><div class=\"grow\">" +
          '<div class="t">' + esc(c.name) + "</div>" +
          '<div class="m">يتفتح بعد امتحانات «' + esc(chs[i - 1].name) + "» بمتوسط " + (P.passRate || 70) + "٪ · متسلّم " +
          (c.prevTaken || 0) + " من " + (c.prevNeeded || 0) + "</div></div>" +
          '<span class="badge">مقفول</span></div>';
      } else {
        html += chapterItem(c, i);
      }
    });
    html += "</div></div>";
    app.innerHTML = html;
    bindGo();
  }

  function renderChapter(chapterId) {
    var prog = myProgress();
    var chs = Core.chaptersState(prog, CONTENT);
    var idx = -1;
    chs.forEach(function (c, i) { if (c.id === chapterId) idx = i; });
    if (idx < 0) return go("/chapters");
    var c = chs[idx];
    if (!c.unlocked) return renderChapters();

    var html = '<div class="screen">' +
      '<a href="#/chapters" class="sub" style="display:inline-block;margin-bottom:6px">‹ كل الفصول</a>' +
      "<h1>" + esc(c.name) + "</h1>" +
      '<p class="sub">الفصل ' + (idx + 1) + " من " + chs.length + " — " + c.done + " من " + c.total + " دروس خلصت" +
      (c.avg !== null ? " · متوسط الدرجات " + c.avg + "٪" : "") + "</p>" +
      '<div class="list">';
    c.lessons.forEach(function (l, i) {
      var st = Core.lessonState(prog, l, CONTENT);
      var numCls = st.done ? "ok" : "";
      var badge = st.hasExam
        ? (st.official === null
            ? '<span class="badge">' + (st.quick ? "سؤال سريع" : "امتحان لم يبدأ") + '</span>'
            : (st.quick
                ? (st.official > 0 ? '<span class="badge ok">✓</span>' : '<span class="badge bad">✕</span>')
                : pctBadge(st.official)))
        : (st.watched ? '<span class="badge ok">اتشاف</span>' : '<span class="badge">فيديو</span>');
      html += '<div class="item" data-go="/lesson/' + esc(l.id) + '">' +
        '<span class="num ' + numCls + '">' + (st.done ? "✓" : i + 1) + "</span>" +
        '<div class="grow"><div class="t">' + esc(l.name) + "</div>" +
        '<div class="m">' + esc(l.code) + (st.watchedPct ? " · شوفت " + st.watchedPct + "٪" : "") +
        (st.attempts ? " · " + st.attempts + " محاولة" : "") + "</div></div>" +
        badge + '<span class="go">›</span></div>';
    });
    html += "</div>";
    if (idx + 1 < chs.length) {
      html += '<div class="note" style="margin-top:14px">الفصل التالي: <b>' + esc(chs[idx + 1].name) + "</b> — " +
        (chs[idx + 1].unlocked ? "مفتوح" : "بيتفتح بعد ما تجيب " + (P.passRate || 70) + "٪ في امتحانات الفصل ده") + "</div>";
    }
    html += "</div>";
    app.innerHTML = html;
    bindGo();
  }

  /* ============ الدرس ============ */
  function renderLesson(lessonId) {
    var prog = myProgress();
    var lesson = Core.findLesson(CONTENT, lessonId);
    if (!lesson) return go("/chapters");
    var ch = Core.findChapterOfLesson(CONTENT, lessonId);
    var st = Core.lessonState(prog, lesson, CONTENT);
    var vids = lesson.videos || [];
    var first = vids[0];

    var html = '<div class="screen">' +
      '<a href="#/chapter/' + esc(ch.id) + '" class="sub" style="display:inline-block;margin-bottom:6px">‹ ' + esc(ch.name) + "</a>" +
      "<h1>" + esc(lesson.name) + "</h1>" +
      '<p class="sub">' + lessonLabel(lesson) + (vids.length ? " · " + plural(vids.length, "فيديو واحد", "فيديوهات", "فيديو") : "") + "</p>";
    if (lesson.reviewOnly && !st.hasExam) {
      html += '<div class="note" style="margin-bottom:10px">درس مراجعة — فيديو فقط، من غير امتحان.</div>';
    }

    if (first) {
      html += '<div class="player"><div id="ytHost"></div></div>' +
        '<div class="card tight" style="margin-top:10px">' +
          '<div class="row between" style="margin-bottom:6px"><span class="sub" style="margin:0">مشاهدة الدرس</span>' +
          '<span class="badge" id="watchBadge">' + st.watchedPct + "٪</span></div>" +
          '<div class="bar"><i id="watchBar" style="width:' + st.watchedPct + '%"></i></div>' +
          '<div class="sub" style="margin:8px 0 0">بيتحسب وقت المشاهدة الفعلي. الهدف ' + (P.watchGoal || 80) + "٪ من الفيديو.</div>" +
        "</div>";
      if (vids.length > 1) {
        html += '<div class="list" style="margin-top:10px">';
        vids.slice(1).forEach(function (v) {
          html += '<div class="item" data-video="' + esc(v.id) + '"><span class="num">▶</span><div class="grow"><div class="t">' + esc(v.title) + "</div><div class=\"m\">فيديو تاني لنفس الدرس</div></div></div>";
        });
        html += "</div>";
      }
    } else {
      html += '<div class="note">' + (st.hasExam ? "الدرس ده امتحان — مفيش فيديو." : "لم يُنشر الفيديو على القناة بعد.") + "</div>";
    }

    if (st.hasExam) {
      var isQuick = lesson.exam.questions.length === 1;
      var quickOk = st.official !== null && st.official > 0;
      html += '<div class="card" style="margin-top:14px">' +
        '<div class="row between"><div class="grow"><h3>' + (isQuick ? "سؤال سريع" : "امتحان الدرس") + "</h3>" +
        '<p class="sub" style="margin:0">' + (isQuick
          ? "سؤال واحد · تعرف الصواب والخطأ مع الشرح، دون نسبة"
          : plural(lesson.exam.questions.length, "سؤال واحد", "أسئلة", "سؤالًا") + " اختيار من متعدد · بيتصحح فورًا") + "</p></div>" +
        (st.official === null ? "" : (isQuick
          ? (quickOk ? '<span class="badge ok">أجبت صحيحًا ✓</span>' : '<span class="badge bad">أجبت خطأً ✕</span>')
          : pctBadge(st.official))) + "</div>";
      if (st.official !== null) {
        html += isQuick
          ? '<div class="note" style="margin-top:10px">' + (quickOk ? "إجابتك صح ✓ — اقرا الشرح تحت السؤال." : "إجابتك غلط ✕ — اقرا الشرح تحت السؤال وجرب تاني.") + "</div>"
          : '<div class="note" style="margin-top:10px">الدرجة الرسمية: <b>' + st.official + "٪</b>" +
            (st.best !== null && st.best !== st.official ? " · أحسن محاولة تدريب: " + st.best + "٪" : "") +
            " · عدد المحاولات: " + st.attempts + "</div>";
      } else {
        html += '<div class="note" style="margin-top:10px">' + (isQuick ? "أجب لتعرف الصواب والخطأ فورًا." : "الإجابة الصح ونقاط الضعف بتظهر بعد التسليم بس.") + "</div>";
      }
      html += '<div class="btn-row">' +
        '<button class="btn ' + (st.official === null ? "accent" : "ghost") + '" type="button" data-go="/exam/' + esc(lesson.exam.id) + '">' +
        (isQuick ? (st.official === null ? "ابدأ السؤال" : "جرّب السؤال تاني") : (st.official === null ? "ابدأ الامتحان" : "إعادة تدريب")) + "</button></div>" +
        (!isQuick && st.official !== null && st.official < (P.passRate || 70) ? '<div class="note bad" style="margin-top:10px">درجتك أقل من ' + (P.passRate || 70) + "٪ — راجع الفيديو مرة أخرى وجرّب إعادة التدريب، وستبقى الدرجة الرسمية هي المحاولة الأولى." : "") +
        "</div>";
    }

    var chs = Core.chaptersState(prog, CONTENT);
    var ci = -1; chs.forEach(function (x, i) { if (x.id === ch.id) ci = i; });
    var pos = ch.lessons.map(function (l) { return l.id; }).indexOf(lesson.id);
    var nextL = ch.lessons[pos + 1] || (chs[ci + 1] && chs[ci + 1].unlocked ? chs[ci + 1].lessons[0] : null);
    if (nextL) {
      html += '<button class="btn ghost" style="margin-top:12px" type="button" data-go="/lesson/' + esc(nextL.id) + '">الدرس الجاي: ' + esc(nextL.name) + "</button>";
    }

    html += "</div>";
    app.innerHTML = html;
    bindGo();
    if (first) startWatch(lesson.id, first.id);
    Array.prototype.forEach.call(app.querySelectorAll("[data-video]"), function (el) {
      el.onclick = function () {
        var id = el.getAttribute("data-video");
        stopWatchTimer();
        document.getElementById("ytHost").innerHTML = "";
        startWatch(lesson.id, id);
      };
    });
  }

  /* ============ المشاهدة ============ */
  function ensureYT(cb) {
    if (window.YT && window.YT.Player) return cb();
    if (!window.__ytq) {
      window.__ytq = [];
      var s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = function () { window.__ytFail = true; };
      document.head.appendChild(s);
      window.onYouTubeIframeAPIReady = function () {
        var q = window.__ytq || []; window.__ytq = [];
        q.forEach(function (f) { try { f(); } catch (e) {} });
      };
    }
    window.__ytq.push(cb);
  }

  function startWatch(lessonId, videoId) {
    yt.lessonId = lessonId; yt.acc = 0; yt.last = 0;
    var host = document.getElementById("ytHost");
    if (!host) return;
    host.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(videoId) +
      '?enablejsapi=1&rel=0&modestbranding=1&playsinline=1&hl=ar&origin=' + encodeURIComponent(location.origin) +
      '" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen title="فيديو الدرس"></iframe>';
    ensureYT(function () {
      try {
        var frame = host.querySelector("iframe");
        yt.player = new window.YT.Player(frame, {
          events: {
            onReady: function (e) { yt.dur = e.target.getDuration ? e.target.getDuration() : 0; startWatchTimer(); },
            onStateChange: function (e) {
              if (e.data === 1 && !yt.timer) startWatchTimer();
            }
          }
        });
      } catch (err) { startWatchTimer(); }
    });
  }

  function startWatchTimer() {
    if (yt.timer) return;
    yt.timer = setInterval(tick, 5000);
  }
  function stopWatchTimer() {
    if (yt.timer) { clearInterval(yt.timer); yt.timer = null; }
    flushWatch();
  }
  function tick() {
    if (!yt.player || !yt.lessonId) return;
    var playing = false, t = 0, d = 0;
    try {
      playing = yt.player.getPlayerState && yt.player.getPlayerState() === 1;
      t = yt.player.getCurrentTime ? yt.player.getCurrentTime() : 0;
      d = yt.player.getDuration ? yt.player.getDuration() : 0;
    } catch (e) { return; }
    if (d) yt.dur = d;
    if (playing && t > 0) {
      if (yt.last && t > yt.last) {
        var delta = t - yt.last;
        if (delta > 0 && delta < 20) yt.acc += delta;
      }
      yt.last = t;
      if (yt.acc >= 10) flushWatch();
    }
  }
  function flushWatch() {
    if (!yt.lessonId || yt.acc < 3) return;
    var prog = myProgress();
    var sent = yt.acc;
    Core.addWatch(prog, yt.lessonId, yt.acc, yt.dur);
    yt.acc = 0;
    save();
    sync(function (c) { c.watch({ lessonId: yt.lessonId, seconds: Math.round(sent), duration: Math.round(yt.dur || 0) }); });
    var st = Core.lessonState(prog, Core.findLesson(CONTENT, yt.lessonId), CONTENT);
    var bar = document.getElementById("watchBar"), badge = document.getElementById("watchBadge");
    if (bar) bar.style.width = st.watchedPct + "%";
    if (badge) badge.textContent = st.watchedPct + "٪";
  }
  window.addEventListener("beforeunload", function () { flushWatch(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) flushWatch(); });

  /* ============ الامتحان ============ */
  function findExam(examId) {
    var out = null;
    Core.allLessons(CONTENT).forEach(function (l) { if (l.exam && l.exam.id === examId) out = l; });
    return out;
  }

  function shuffleOrder(options, seedStr) {
    var pinned = [], free = [];
    options.forEach(function (o, i) {
      if (/كل ما سبق|جميع ما سبق|لا شيء مما سبق|لا شىء مما سبق/.test(String(o))) pinned.push(i);
      else free.push(i);
    });
    var h = 2166136261;
    for (var k = 0; k < seedStr.length; k++) { h ^= seedStr.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0; }
    function rnd() { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }
    for (var i = free.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = free[i]; free[i] = free[j]; free[j] = t; }
    return free.concat(pinned);
  }

  function renderExam(examId) {
    var lesson = findExam(examId);
    if (!lesson) return go("/chapters");
    var prog = myProgress();
    var att = Core.attemptsOf(prog, examId);
    var isPractice = att.length > 0;
    var answers = new Array(lesson.exam.questions.length).fill(null);
    var seedBase = (state.session || "") + "|" + examId + "|" + att.length;
    var perms = lesson.exam.questions.map(function (q, qi) {
      if (q.noShuffle) return q.o.map(function (_, k) { return k; });
      return shuffleOrder(q.o, seedBase + "|" + qi);
    });

    var quickQ = lesson.exam.questions.length === 1;
    var html = '<div class="screen">' +
      '<a href="#/lesson/' + esc(lesson.id) + '" class="sub" style="display:inline-block;margin-bottom:6px">‹ ' + esc(lesson.name) + "</a>" +
      "<h1>" + (quickQ ? "سؤال سريع: " : "امتحان: ") + esc(lesson.name) + "</h1>" +
      (quickQ
        ? (isPractice
            ? '<div class="note gold">إعادة السؤال <b>تدريب</b> — نتيجتك الأولى محفوظة.</div>'
            : '<div class="note">أجب لتعرف الصواب والخطأ فورًا، مع الشرح.</div>')
        : (isPractice
            ? '<div class="note gold">هذه محاولة <b>تدريب</b>. درجتك الرسمية هي المحاولة الأولى: <b>' + att[0].pct + "٪</b> — ولن تتغير.</div>"
            : '<div class="note">هذه هي <b>المحاولة الرسمية</b> — الدرجة التي تُحتسب في التقرير. أجب عن جميع الأسئلة بتركيز.</div>')) +
      '<div id="qWrap">';
    var openCount = 0;
    lesson.exam.questions.forEach(function (q, i) {
      if (q.open) {
        openCount++;
        html += '<div class="q card tight" data-q="' + i + '">' +
          '<div class="qtext"><span class="qnum">' + (i + 1) + "</span>" + esc(q.q) + "</div>" +
          '<div class="note" style="margin:8px 0">سؤال مقالي — اكتب حلك في الكراسة، وبعدين شوف الإجابة النموذجية. مش بيتحسب في الدرجة.</div>' +
          '<button class="btn ghost sm" type="button" data-reveal="' + i + '">أظهر الإجابة النموذجية</button>' +
          '<div class="note gold" id="rev' + i + '" style="display:none;margin-top:8px">' + esc(q.answer || "") + "</div>" +
          "</div>";
        return;
      }
      html += '<div class="q card tight" data-q="' + i + '">' +
        '<div class="qtext"><span class="qnum">' + (i + 1) + "</span>" + esc(q.q) + "</div>";
      perms[i].forEach(function (oi, di) {
        html += '<button class="opt" type="button" data-q="' + i + '" data-o="' + oi + '">' +
          '<span class="mark">' + ["أ", "ب", "ج", "د"][di] + "</span><span>" + esc(q.o[oi]) + "</span></button>";
      });
      html += "</div>";
    });
    html += "</div>" +
      (quickQ ? "" : '<div class="note" id="examHint">أجبت 0 من ' + lesson.exam.questions.length + "</div>") +
      '<button class="btn accent" id="submitExam" type="button" disabled>' + (quickQ ? "تحقق من الإجابة" : "سلّم الامتحان") + "</button>" +
      "</div>";
    app.innerHTML = html;

    Array.prototype.forEach.call(app.querySelectorAll("[data-reveal]"), function (btn) {
      btn.onclick = function () {
        var i = btn.getAttribute("data-reveal");
        var el = document.getElementById("rev" + i);
        if (el) el.style.display = el.style.display === "none" ? "block" : "none";
      };
    });

    Array.prototype.forEach.call(app.querySelectorAll(".opt"), function (btn) {
      btn.onclick = function () {
        var qi = +btn.getAttribute("data-q"), oi = +btn.getAttribute("data-o");
        answers[qi] = oi;
        Array.prototype.forEach.call(app.querySelectorAll('.opt[data-q="' + qi + '"]'), function (b) {
          b.classList.toggle("sel", b === btn);
        });
        var done = answers.filter(function (a) { return a !== null; }).length;
        var need = answers.length - openCount;
        var hint = document.getElementById("examHint");
        if (hint) hint.textContent = "أجبت " + done + " من " + need;
        document.getElementById("submitExam").disabled = done !== need;
      };
    });

    document.getElementById("submitExam").onclick = function () {
      var res = Core.gradeExam(lesson.exam, answers);
      Core.addAttempt(prog, examId, res);
      save();
      sync(function (c) {
        c.attempt({ examId: examId, lessonId: lesson.id, chapterId: (Core.findChapterOfLesson(CONTENT, lesson.id) || {}).id || "",
          answers: res.answers, correct: res.correct, total: res.total });
      });
      pendingResult = { examId: examId, lessonId: lesson.id, result: res, wasPractice: isPractice, firstPct: isPractice ? att[0].pct : null };
      go("/result/" + examId);
    };
  }

  function renderResult(examId) {
    if (!pendingResult || pendingResult.examId !== examId) {
      var lesson0 = findExam(examId);
      if (!lesson0) return go("/chapters");
      return go("/lesson/" + lesson0.id);
    }
    var r = pendingResult;
    var lesson = findExam(examId);
    var quick = lesson.exam.questions.length === 1;
    var pass = r.result.pct >= (P.passRate || 70);
    var html = '<div class="screen">';
    if (quick) {
      var ok = r.result.correct > 0;
      html += '<div class="score-hero">' +
        '<div class="big ' + (ok ? "ok" : "bad") + '">' + (ok ? "✓" : "✕") + "</div>" +
        '<div class="lbl">' + (ok ? "إجابة صحيحة" : "إجابة غير صحيحة") + "</div>" +
        '<div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">' +
        '<span class="badge">سؤال سريع</span>' + (r.wasPractice ? '<span class="badge">محاولة تدريب</span>' : "") + "</div>" +
      "</div>";
    } else {
      html += '<div class="score-hero">' +
        '<div class="big ' + (pass ? "ok" : "bad") + '">' + r.result.pct + "٪</div>" +
        '<div class="lbl">' + r.result.correct + " صح من " + r.result.total + "</div>" +
        '<div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">' + (pass ? '<span class="badge ok">عدّيت</span>' : '<span class="badge bad">محتاج مراجعة</span>') +
        (r.wasPractice ? '<span class="badge">محاولة تدريب</span>' : '<span class="badge gold">المحاولة الرسمية</span>') + "</div>" +
      "</div>";
      if (r.wasPractice) {
        html += '<div class="note">درجتك الرسمية فضلت <b>' + r.firstPct + "٪</b> (المحاولة الأولى). هذه محاولة تدريب.</div>";
      } else {
        html += '<div class="note gold">هذه درجتك الرسمية في الدرس. أي إعادة بعد ذلك تُحتسب تدريبًا.</div>';
      }
      if (!pass) {
        html += '<div class="note bad">الأقل من ' + (P.passRate || 70) + "٪ تمنع فتح الفصل التالي. راجع الفيديو واقرأ الشرح تحت كل سؤال، ثم حاول مرة أخرى.</div>";
      }
    }
    html += "<h2>الإجابات الصح والشرح</h2>";
    lesson.exam.questions.forEach(function (q, i) {
      var d = r.result.detail[i];
      html += '<div class="card tight"><div class="qtext"><span class="qnum">' + (i + 1) + "</span>" + esc(q.q) + "</div>";
      if (q.open) {
        html += '<div class="note gold" style="margin:8px 0 0">الإجابة النموذجية: ' + esc(q.answer || "") + "</div></div>";
        return;
      }
      q.o.forEach(function (opt, oi) {
        var cls = oi === q.a ? "correct" : (oi === d.chosen ? "wrong" : "");
        html += '<div class="opt ' + cls + '"><span class="mark">' + (oi === q.a ? "✓" : (oi === d.chosen ? "✕" : ["أ", "ب", "ج", "د"][oi])) + "</span><span>" + esc(opt) + "</span></div>";
      });
      if (q.e) html += '<div class="note" style="margin:8px 0 0">' + esc(q.e) + "</div>";
      html += "</div>";
    });
    html += '<div class="btn-row" style="margin-top:14px">' +
      '<button class="btn ghost" type="button" data-go="/lesson/' + esc(lesson.id) + '">رجّع للدرس</button>' +
      '<button class="btn" type="button" data-go="/exam/' + esc(examId) + '">إعادة تدريب</button>' +
      "</div></div>";
    app.innerHTML = html;
    bindGo();
  }

  /* ============ تقرير ولي الأمر ============ */
  function phoneOrDemo(p) {
    var digits = String(p || "").replace(/\D/g, "");
    if (/^0100{5,}/.test(digits) || /^0{6,}/.test(digits)) return "بيانات تجريبية";
    return ltr(Core.formatPhone(p));
  }
  function renderReport() {
    var st = me();
    var prog = myProgress();
    var rep = Core.report(prog, CONTENT, st);
    var html = '<div class="screen">' +
      '<div class="row between no-print"><h1 style="margin:0">تقرير ولي الأمر</h1>' +
      '<button class="btn ghost sm" type="button" id="printBtn">طباعة / PDF</button></div>' +
      '<p class="sub">الطالب: <b>' + esc(st.name) + "</b> · " + phoneOrDemo(st.phone) +
      " · ولي الأمر: " + phoneOrDemo(st.parentPhone) + "</p>" +
      '<div class="note gold">آخر نشاط: ' + esc(fmtDate(rep.generatedAt)) + "</div>";

    html += '<div class="stats">' +
      '<div class="stat"><div class="v">' + rep.overall.pct + '٪</div><div class="k">نسبة إتمام المنهج</div></div>' +
      '<div class="stat"><div class="v">' + (rep.overall.avg === null ? "—" : rep.overall.avg + "٪") + '</div><div class="k">متوسط الدرجات الرسمية</div></div>' +
      '<div class="stat"><div class="v">' + rep.watchMinutes + '</div><div class="k">دقيقة مشاهدة</div></div>' +
      "</div>";

    html += '<h2>التوصية</h2><div class="card">';
    rep.recommendations.forEach(function (r) {
      html += '<div class="row" style="align-items:flex-start;margin-bottom:8px"><span style="color:var(--accent);font-weight:800">•</span><div class="grow">' + esc(r) + "</div></div>";
    });
    html += "</div>";

    html += '<h2>الدرجات حسب الفصل</h2><div class="list">';
    rep.chapters.forEach(function (c, i) {
      html += '<div class="item"><span class="num ' + (c.avg !== null && c.avg >= (P.passRate || 70) ? "ok" : "") + '">' + (i + 1) + "</span>" +
        '<div class="grow"><div class="t">' + esc(c.name) + "</div>" +
        '<div class="m">' + c.done + " من " + c.total + " دروس" + (c.avg === null ? " · مفيش امتحانات متسلّمة" : " · متوسط " + c.avg + "٪") + "</div></div>" +
        (c.avg === null ? '<span class="badge">—</span>' : pctBadge(c.avg)) + "</div>";
    });
    html += "</div>";

    if (rep.weak.length) {
      html += '<h2>نقاط الضعف</h2><div class="list">';
      rep.weak.forEach(function (w) {
        html += '<div class="item"><span class="num gold">!</span><div class="grow"><div class="t">' + esc(w.lesson.name) + "</div>" +
          '<div class="m">' + esc(w.chapter.name) + " · الدرجة الرسمية " + w.pct + "٪" + (w.best !== null && w.best !== w.pct ? " · أحسن تدريب " + w.best + "٪" : "") + "</div></div></div>";
      });
      html += "</div>";
    }

    html += '<h2>آخر ٧ أيام</h2><div class="card">' +
      '<div class="row between"><span>دقايق مشاهدة</span><b>' + rep.week.minutes + "</b></div>" +
      '<div class="row between" style="margin-top:6px"><span>امتحانات اتسلّمت</span><b>' + rep.week.exams + "</b></div>" +
      '<div class="row between" style="margin-top:6px"><span>متوسط درجات الأسبوع</span><b>' + (rep.week.avg === null ? "—" : rep.week.avg + "٪") + "</b></div>";
    var quickIds = {};
    Core.allLessons(CONTENT).forEach(function (l) {
      if (l.exam && l.exam.questions && l.exam.questions.length === 1) quickIds[l.exam.id] = true;
    });
    if (rep.week.quick && rep.week.quick.length) {
      html += '<div class="sub" style="margin:10px 0 4px">أسئلة سريعة</div>';
      rep.week.quick.forEach(function (q) {
        html += '<div class="row between" style="font-size:13px;padding:4px 0;border-top:1px solid var(--line)">' +
          "<span>" + esc(q.lesson) + "</span><span>" + (q.correct ? "أجبت صحيحًا ✓" : "أجبت خطأً ✕") + "</span></div>";
      });
    }
    if (rep.week.attempts.length) {
      html += '<div class="sub" style="margin:10px 0 4px">آخر المحاولات</div>';
      rep.week.attempts.forEach(function (a) {
        var l = Core.findLesson(CONTENT, findLessonByExam(a.examId));
        html += '<div class="row between" style="font-size:13px;padding:4px 0;border-top:1px solid var(--line)">' +
          "<span>" + esc(l ? l.name : "") + "</span><span>" +
          (quickIds[a.examId] ? (a.attempt.correct > 0 ? "أجبت صحيحًا ✓" : "أجبت خطأً ✕") : a.attempt.pct + "٪") + "</span></div>";
      });
    }
    html += "</div>";

    html += '<div class="btn-row no-print" style="margin-top:16px">' +
      '<button class="btn" type="button" id="shareBtn">إرسال على واتساب</button>' +
      '<button class="btn ghost" type="button" data-go="/home">رجّع للرئيسية</button></div>' +
      '<p class="foot">' + esc(P.name) + " — " + esc(P.version) + "</p>" +
      "</div>";
    app.innerHTML = html;
    bindGo();
    document.getElementById("printBtn").onclick = function () { window.print(); };
    document.getElementById("shareBtn").onclick = function () { shareReport(rep); };
  }

  function findLessonByExam(examId) {
    var id = null;
    Core.allLessons(CONTENT).forEach(function (l) { if (l.exam && l.exam.id === examId) id = l.id; });
    return id;
  }

  function shareReport(rep) {
    var lines = [];
    lines.push("تقرير مستوى " + rep.student.name + " — " + P.name);
    lines.push("إتمام المنهج: " + rep.overall.pct + "٪ · متوسط الدرجات: " + (rep.overall.avg === null ? "—" : rep.overall.avg + "٪"));
    lines.push("وقت المشاهدة: " + rep.watchMinutes + " دقيقة");
    if (rep.weak.length) {
      lines.push("محتاج يراجع: " + rep.weak.slice(0, 3).map(function (w) { return w.lesson.name; }).join(" · "));
    }
    lines.push(rep.recommendations[0] || "");
    var text = encodeURIComponent(lines.filter(Boolean).join("\n"));
    window.open("https://wa.me/?text=" + text, "_blank");
  }

  /* ============ حسابي ============ */
  function renderAccount() {
    var st = me();
    var prog = myProgress();
    var ov = Core.overall(prog, CONTENT);
    var html = '<div class="screen"><h1>حسابي</h1>' +
      '<div class="card">' +
        '<div class="row between"><span class="sub" style="margin:0">الاسم</span><b>' + esc(st.name) + "</b></div>" +
        '<div class="row between" style="margin-top:6px"><span class="sub" style="margin:0">الموبايل</span><b class="ltr">' + esc(Core.formatPhone(st.phone)) + "</b></div>" +
        '<div class="row between" style="margin-top:6px"><span class="sub" style="margin:0">ولي الأمر</span><b class="ltr">' + esc(Core.formatPhone(st.parentPhone)) + "</b></div>" +
        '<div class="row between" style="margin-top:6px"><span class="sub" style="margin:0">الصف</span><b>' + esc(CONTENT.grades[0].name) + "</b></div>" +
        '<div class="row between" style="margin-top:6px"><span class="sub" style="margin:0">التقدم</span><b>' + ov.pct + "٪ · " + ov.done + " من " + ov.lessons + "</b></div>" +
      "</div>" +
      '<div class="card"><h3>لوحة الأستاذ</h3><p class="sub">استيراد أسئلة من PDF، وطلاب الجهاز، وتصدير CSV.</p>' +
      '<button class="btn ghost" type="button" data-go="/teacher">افتح لوحة الأستاذ</button></div>' +
      '<div class="btn-row"><button class="btn ghost" id="logoutBtn" type="button">خروج</button>' +
      '<button class="btn ghost" id="resetBtn" type="button">تصفير تقدمي</button></div>' +
      '<p class="foot">' + esc(P.version) + (serverMode() ? " · حسابك محفوظ على السيرفر" : " · البيانات على جهازك بس") + "</p></div>";
    app.innerHTML = html;
    bindGo();
    document.getElementById("logoutBtn").onclick = function () { state.session = null; save(); unscopeGrade(); go("/login"); };
    document.getElementById("resetBtn").onclick = function () {
      if (!confirm("سيتم حذف كل درجاتك ومشاهدتك على هذا الجهاز. هل أنت متأكد؟")) return;
      state.progress[state.session] = Core.emptyProgress();
      save(); toast("تم التصفير", "ok"); go("/home");
    };
  }

  /* ============ لوحة الأستاذ ============ */
  function renderTeacher() {
    var rows = Object.keys(state.students).map(function (ph) {
      var s = state.students[ph];
      var prog = state.progress[ph] || Core.emptyProgress();
      var ov = Core.overall(prog, CONTENT);
      return { s: s, ov: ov, minutes: Core.watchMinutes(prog) };
    });
    var html = '<div class="screen">' +
      '<a href="#/account" class="sub" style="display:inline-block;margin-bottom:6px">‹ حسابي</a>' +
      "<h1>لوحة الأستاذ</h1>" +
      '<div class="note">يظهر الطلاب المسجلون على هذا الجهاز فقط. لعرض طلاب جميع الأجهزة يلزم خادم، وهو غير متوفر في النسخة التجريبية.</div>' +
      '<h2>الطلاب (' + rows.length + ")</h2><div class=\"list\">";
    if (!rows.length) html += '<div class="note">لا يوجد طلاب مسجلون بعد.</div>';
    rows.forEach(function (r) {
      html += '<div class="item"><span class="num">' + esc(r.s.name.charAt(0)) + "</span>" +
        '<div class="grow"><div class="t">' + esc(r.s.name) + "</div>" +
        '<div class="m">' + esc(Core.formatPhone(r.s.phone)) + " · ولي الأمر " + esc(Core.formatPhone(r.s.parentPhone)) + "</div></div>" +
        '<div class="m">' + r.ov.pct + "٪ · " + r.ov.done + "/" + r.ov.lessons + "</div></div>";
    });
    html += "</div>" +
      '<button class="btn ghost" id="csvBtn" type="button" style="margin-top:12px">تصدير CSV</button>' +
      '<h2>استيراد أسئلة من PDF</h2>' +
      '<div class="card"><p class="sub">اختار ملف PDF فيه أسئلة اختيار من متعدد (أ / ب / ج / د). المنصة بتقرا الأسئلة، وبعدها تحدد الإجابة الصح وتصدّرها كملف JSON نضيفه للمحتوى.</p>' +
      '<input type="file" id="pdfInput" accept="application/pdf" style="margin-bottom:10px">' +
      '<div id="pdfOut"></div></div>' +
      '<h2>بنك الأسئلة المستورد</h2><div id="bankOut"></div>' +
      "</div>";
    app.innerHTML = html;
    bindGo();
    document.getElementById("csvBtn").onclick = exportCsv;
    document.getElementById("pdfInput").onchange = onPdf;
    renderBank();
  }

  function exportCsv() {
    var lines = ["الاسم,الموبايل,ولي الأمر,إتمام المنهج,متوسط الدرجات,دقايق المشاهدة"];
    Object.keys(state.students).forEach(function (ph) {
      var s = state.students[ph];
      var prog = state.progress[ph] || Core.emptyProgress();
      var ov = Core.overall(prog, CONTENT);
      lines.push([s.name, s.phone, s.parentPhone, ov.pct + "%", (ov.avg === null ? "" : ov.avg + "%"), Core.watchMinutes(prog)].join(","));
    });
    download("students.csv", "\ufeff" + lines.join("\n"), "text/csv;charset=utf-8");
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function onPdf(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var out = document.getElementById("pdfOut");
    out.innerHTML = '<div class="note">جاري قراءة الملف…</div>';
    loadPdfJs().then(function (pdfjs) {
      var fr = new FileReader();
      fr.onload = function () {
        pdfjs.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function (doc) {
          var pages = [];
          for (var i = 1; i <= doc.numPages; i++) pages.push(i);
          return Promise.all(pages.map(function (n) {
            return doc.getPage(n).then(function (p) { return p.getTextContent(); });
          }));
        }).then(function (contents) {
          var text = contents.map(function (c) {
            return c.items.map(function (it) { return it.str; }).join(" ");
          }).join("\n");
          var qs = parseQuestions(text);
          if (!qs.length) {
            out.innerHTML = '<div class="note bad">ما لقيتش أسئلة بالشكل المتوقع (رقم + سؤال + اختيارات أ/ب/ج/د). جرّب ملف فيه الأسئلة بس.</div>';
            return;
          }
          showParsed(qs, out);
        }).catch(function () {
          out.innerHTML = '<div class="note bad">الملف غير مقروء كـ PDF نصي (قد يكون صورة).</div>';
        });
      };
      fr.readAsArrayBuffer(file);
    }).catch(function () {
      out.innerHTML = '<div class="note bad">مكتبة قراءة PDF غير متاحة الآن (تحتاج اتصالًا أول مرة).</div>';
    });
  }

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      s.onload = function () {
        try {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        } catch (e) {}
        resolve(window.pdfjsLib);
      };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function parseQuestions(text) {
    var clean = text.replace(/\s+/g, " ").replace(/[\u202a-\u202e\u200e\u200f\u2066-\u2069]/g, "");
    var out = [];
    var re = /(\d{1,3})\s*[-.)]?\s*([^؟?]{8,240}?[؟?])\s*\(?أ\)?\s*([^()]{1,120}?)\s*\(?ب\)?\s*([^()]{1,120}?)\s*\(?ج\)?\s*([^()]{1,120}?)\s*\(?د\)?\s*([^()]{1,120}?)(?=\s*\d{1,3}\s*[-.)]|\s*$)/g;
    var m;
    while ((m = re.exec(clean)) !== null) {
      out.push({
        q: m[2].trim(),
        o: [m[3].trim(), m[4].trim(), m[5].trim(), m[6].trim()],
        a: 0, e: ""
      });
      if (out.length > 60) break;
    }
    return out;
  }

  function showParsed(qs, out) {
    var html = '<div class="note ok">لقيت ' + qs.length + " سؤال. ظبط الإجابة الصح لكل سؤال:</div>";
    qs.forEach(function (q, i) {
      html += '<div class="card tight" data-pq="' + i + '"><div class="qtext">' + (i + 1) + ". " + esc(q.q) + "</div>";
      q.o.forEach(function (o, oi) {
        html += '<button class="opt' + (oi === 0 ? " correct" : "") + '" type="button" data-pq="' + i + '" data-po="' + oi + '"><span class="mark">' + ["أ", "ب", "ج", "د"][oi] + "</span><span>" + esc(o) + "</span></button>";
      });
      html += "</div>";
    });
    html += '<button class="btn" id="saveBank" type="button">احفظ في بنك الأسئلة</button>';
    out.innerHTML = html;
    Array.prototype.forEach.call(out.querySelectorAll(".opt"), function (b) {
      b.onclick = function () {
        var qi = +b.getAttribute("data-pq"), oi = +b.getAttribute("data-po");
        qs[qi].a = oi;
        Array.prototype.forEach.call(out.querySelectorAll('.opt[data-pq="' + qi + '"]'), function (x) {
          x.classList.toggle("correct", x === b);
        });
      };
    });
    document.getElementById("saveBank").onclick = function () {
      state.teacher.bank = (state.teacher.bank || []).concat(qs);
      save(); renderBank(); toast("اتحفظ " + qs.length + " سؤال", "ok");
      out.innerHTML = "";
    };
  }

  function renderBank() {
    var box = document.getElementById("bankOut");
    if (!box) return;
    var bank = (state.teacher.bank || []);
    if (!bank.length) { box.innerHTML = '<div class="note">البنك فاضي.</div>'; return; }
    box.innerHTML = '<div class="note">' + bank.length + " سؤال في البنك.</div>" +
      '<div class="btn-row"><button class="btn ghost" id="bankExport" type="button">تصدير JSON</button>' +
      '<button class="btn ghost" id="bankClear" type="button">مسح البنك</button></div>';
    document.getElementById("bankExport").onclick = function () {
      download("questions.json", JSON.stringify({ questions: bank }, null, 2), "application/json");
    };
    document.getElementById("bankClear").onclick = function () {
      if (!confirm("تمسح بنك الأسئلة؟")) return;
      state.teacher.bank = []; save(); renderBank();
    };
  }

  /* ============ أدوات عامة ============ */
  function bindGo() {
    Array.prototype.forEach.call(app.querySelectorAll("[data-go]"), function (el) {
      var dest = el.getAttribute("data-go");
      if (!dest) return;
      el.style.cursor = "pointer";
      el.onclick = function (ev) {
        if (ev.target.closest("[data-go]") !== el && ev.target !== el) return;
        flushWatch();
        go(dest);
      };
    });
  }

  /* ============ PWA ============ */
  var deferredPrompt = null;
  var installBtn = document.getElementById("installBtn");
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); deferredPrompt = e; installBtn.hidden = false;
  });
  installBtn.onclick = function () {
    if (!deferredPrompt) {
      toast("من كروم: ⋮ ← «تثبيت التطبيق». على الآيفون: مشاركة ← «إضافة للشاشة الرئيسية».", "");
      return;
    }
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function () { deferredPrompt = null; installBtn.hidden = true; });
  };
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  try {
    var bb = document.getElementById("betaBar");
    if (bb) {
      if (serverMode()) {
        bb.hidden = true;
        bb.textContent = "";
      } else {
        bb.hidden = false;
        bb.textContent = "وضع الاختبار المحلي — البيانات على جهازك فقط، بلا سيرفر ولا رسائل";
      }
    }
  } catch (e) {}

  window.addEventListener("hashchange", route);
  route();
})();

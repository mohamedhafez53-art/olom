/* منطق المنصة — دوال نضيفة بدون أي DOM، عشان تتختبر لوحدها */
(function (root) {
  "use strict";

  var STORE_KEY = "olom.state.v1";

  function normalizePhone(v) {
    if (!v) return "";
    var d = String(v).replace(/[^\d]/g, "");
    if (d.indexOf("0020") === 0) d = d.slice(4);
    else if (d.indexOf("20") === 0 && d.length === 12) d = d.slice(2);
    if (d.length === 10 && d.charAt(0) === "1") d = "0" + d;
    return d;
  }

  function isValidMobile(v) {
    return /^01[0125]\d{8}$/.test(normalizePhone(v));
  }

  function formatPhone(v) {
    var d = normalizePhone(v);
    if (d.length !== 11) return v;
    return d.slice(0, 4) + " " + d.slice(4, 7) + " " + d.slice(7);
  }

  function makeCode() {
    var n = "";
    for (var i = 0; i < 6; i++) n += Math.floor(Math.random() * 10);
    return n;
  }

  function hash(s) {
    var h = 5381;
    s = String(s);
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return "h" + h.toString(36);
  }

  function emptyState() {
    return { students: {}, session: null, progress: {}, teacher: {} };
  }

  function emptyProgress() {
    return { watch: {}, exams: {}, startedAt: null };
  }

  /* ---------- محتوى ---------- */

  function allChapters(content) {
    var out = [];
    (content.grades || []).forEach(function (g) {
      (g.chapters || []).forEach(function (c) { out.push(c); });
    });
    return out;
  }

  function allLessons(content) {
    var out = [];
    allChapters(content).forEach(function (c) {
      (c.lessons || []).forEach(function (l) { out.push(l); });
    });
    return out;
  }

  function findLesson(content, lessonId) {
    return allLessons(content).filter(function (l) { return l.id === lessonId; })[0] || null;
  }

  function findChapterOfLesson(content, lessonId) {
    var chs = allChapters(content);
    for (var i = 0; i < chs.length; i++) {
      if ((chs[i].lessons || []).some(function (l) { return l.id === lessonId; })) return chs[i];
    }
    return null;
  }

  /* ---------- التقدم ---------- */

  function watchOf(progress, lessonId) {
    var w = (progress.watch || {})[lessonId];
    return { sec: (w && w.sec) || 0, dur: (w && w.dur) || 0, last: (w && w.last) || null };
  }

  function attemptsOf(progress, examId) {
    return ((progress.exams || {})[examId] || {}).attempts || [];
  }

  function officialPct(progress, examId) {
    var a = attemptsOf(progress, examId);
    return a.length ? a[0].pct : null;
  }

  function bestPct(progress, examId) {
    var a = attemptsOf(progress, examId);
    if (!a.length) return null;
    return a.reduce(function (m, x) { return Math.max(m, x.pct); }, 0);
  }

  function addAttempt(progress, examId, result, at) {
    var p = progress.exams || (progress.exams = {});
    var rec = p[examId] || (p[examId] = { attempts: [] });
    rec.attempts.push({
      at: at || new Date().toISOString(),
      pct: result.pct,
      correct: result.correct,
      total: result.total,
      answers: result.answers
    });
    return rec;
  }

  function addWatch(progress, lessonId, seconds, duration, at) {
    var w = progress.watch || (progress.watch = {});
    var rec = w[lessonId] || (w[lessonId] = { sec: 0, dur: 0, last: null });
    rec.sec = Math.round(rec.sec + Math.max(0, seconds));
    if (duration) rec.dur = Math.round(duration);
    rec.last = at || new Date().toISOString();
    return rec;
  }

  /* ---------- حالة الدرس والفصل ---------- */

  function lessonState(progress, lesson, content) {
    var pr = content.platform || {};
    var goal = pr.watchGoal || 80;
    var watch = watchOf(progress, lesson.id);
    var watchedPct = watch.dur ? Math.min(100, Math.round((watch.sec / watch.dur) * 100)) : 0;
    var hasExam = !!(lesson.exam && lesson.exam.questions && lesson.exam.questions.length);
    var quick = hasExam && lesson.exam.questions.length === 1;
    var official = hasExam ? officialPct(progress, lesson.exam.id) : null;
    var best = hasExam ? bestPct(progress, lesson.exam.id) : null;
    var attempts = hasExam ? attemptsOf(progress, lesson.exam.id).length : 0;
    var passMark = pr.passRate || 70;
    return {
      watchedPct: watchedPct,
      watched: watchedPct >= goal,
      hasExam: hasExam,
      quick: quick,
      official: official,
      best: best,
      attempts: attempts,
      passed: quick ? attempts > 0 : (hasExam ? (official !== null && official >= passMark) : watchedPct >= goal),
      done: quick ? attempts > 0 : (hasExam ? (official !== null && official >= passMark) : watchedPct >= goal)
    };
  }

  function chapterState(progress, chapter, content, chapterIndex, chapters) {
    var pr = content.platform || {};
    var passRate = pr.passRate || 70;
    var lessons = chapter.lessons || [];
    var done = 0, examsCounted = 0, sum = 0;
    lessons.forEach(function (l) {
      var st = lessonState(progress, l, content);
      if (st.done) done++;
      if (st.hasExam && !st.quick && st.official !== null) { examsCounted++; sum += st.official; }
    });
    var avg = examsCounted ? Math.round(sum / examsCounted) : null;
    var unlocked = true;
    if (chapter.free) {
      return {
        id: chapter.id, name: chapter.name, lessons: lessons, done: done, total: lessons.length,
        avg: avg, unlocked: true, prevAvg: null, prevNeeded: 0, prevTaken: 0, passRate: passRate
      };
    }
    if (chapterIndex > 0) {
      var prev = chapters[chapterIndex - 1];
      var prevLessons = prev.lessons || [];
      var prevExamined = prevLessons.filter(function (l) {
        return l.exam && l.exam.questions && l.exam.questions.length > 1;
      });
      if (prevExamined.length) {
        var prevSum = 0, prevN = 0;
        prevExamined.forEach(function (l) {
          var p = officialPct(progress, l.exam.id);
          if (p !== null) { prevSum += p; prevN++; }
        });
        var prevAvg = prevN ? prevSum / prevN : 0;
        unlocked = prevN === prevExamined.length && prevAvg >= passRate;
        avg = avg; // keep
        return {
          id: chapter.id, name: chapter.name, lessons: lessons, done: done, total: lessons.length,
          avg: avg, unlocked: unlocked, prevAvg: Math.round(prevAvg), prevNeeded: prevExamined.length, prevTaken: prevN,
          passRate: passRate
        };
      }
    }
    return {
      id: chapter.id, name: chapter.name, lessons: lessons, done: done, total: lessons.length,
      avg: avg, unlocked: unlocked, prevAvg: null, prevNeeded: 0, prevTaken: 0, passRate: passRate
    };
  }

  function chaptersState(progress, content) {
    var chs = allChapters(content);
    return chs.map(function (c, i) { return chapterState(progress, c, content, i, chs); });
  }

  function overall(progress, content) {
    var lessons = allLessons(content);
    var done = 0, scores = [];
    lessons.forEach(function (l) {
      var st = lessonState(progress, l, content);
      if (st.done) done++;
      if (st.hasExam && !st.quick && st.official !== null) scores.push(st.official);
    });
    var avg = scores.length ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : null;
    return {
      lessons: lessons.length, done: done,
      pct: lessons.length ? Math.round((done / lessons.length) * 100) : 0,
      avg: avg, examsTaken: scores.length
    };
  }

  /* ---------- التقرير ---------- */

  function watchMinutes(progress) {
    var total = 0;
    Object.keys(progress.watch || {}).forEach(function (k) { total += (progress.watch[k].sec || 0); });
    return Math.round(total / 60);
  }

  function watchMinutesSince(progress, sinceMs) {
    var total = 0;
    Object.keys(progress.watch || {}).forEach(function (k) {
      var w = progress.watch[k];
      if (w.last && new Date(w.last).getTime() >= sinceMs) total += (w.sec || 0);
    });
    return Math.round(total / 60);
  }

  function attemptsSince(progress, sinceMs) {
    var out = [];
    Object.keys(progress.exams || {}).forEach(function (examId) {
      (progress.exams[examId].attempts || []).forEach(function (a) {
        if (new Date(a.at).getTime() >= sinceMs) out.push({ examId: examId, attempt: a });
      });
    });
    return out.sort(function (a, b) { return new Date(b.attempt.at) - new Date(a.attempt.at); });
  }

  function weakLessons(progress, content) {
    var out = [];
    allLessons(content).forEach(function (l) {
      var st = lessonState(progress, l, content);
      if (st.hasExam && !st.quick && st.official !== null && st.official < (content.platform.passRate || 70)) {
        var ch = findChapterOfLesson(content, l.id);
        out.push({ lesson: l, chapter: ch, pct: st.official, best: st.best });
      }
    });
    return out.sort(function (a, b) { return a.pct - b.pct; });
  }

  function nextLesson(progress, content) {
    var chs = chaptersState(progress, content);
    for (var i = 0; i < chs.length; i++) {
      if (!chs[i].unlocked) continue;
      for (var j = 0; j < chs[i].lessons.length; j++) {
        var l = chs[i].lessons[j];
        var st = lessonState(progress, l, content);
        if (!st.done) return { chapter: chs[i], lesson: l, state: st };
      }
    }
    return null;
  }

  function report(progress, content, student, now) {
    var t = now ? new Date(now).getTime() : Date.now();
    var week = t - 7 * 24 * 3600 * 1000;
    var chs = chaptersState(progress, content);
    var weak = weakLessons(progress, content);
    var ov = overall(progress, content);
    var weekAttempts = attemptsSince(progress, week);
    var quickIds = {};
    allLessons(content).forEach(function (l) {
      if (l.exam && l.exam.questions && l.exam.questions.length === 1) quickIds[l.exam.id] = l;
    });
    var graded = weekAttempts.filter(function (x) { return !quickIds[x.examId]; });
    var weekAvg = graded.length
      ? Math.round(graded.reduce(function (a, x) { return a + x.attempt.pct; }, 0) / graded.length)
      : null;
    var quickResults = weekAttempts.filter(function (x) { return !!quickIds[x.examId]; }).map(function (x) {
      var l = quickIds[x.examId];
      return { lesson: l.name, correct: x.attempt.correct > 0, at: x.attempt.at };
    });

    var recs = [];
    weak.slice(0, 3).forEach(function (w) {
      recs.push("راجع درس «" + w.lesson.name + "» (فصل " + w.chapter.name + ") — درجته الرسمية " + w.pct + "٪");
    });
    for (var i = 0; i < chs.length; i++) {
      if (!chs[i].unlocked) continue;
      var unwatched = chs[i].lessons.filter(function (l) {
        return !lessonState(progress, l, content).watched;
      });
      if (unwatched.length) {
        recs.push("لسه ما اتفرجش على " + (unwatched.length === 1 ? "فيديو درس واحد" : unwatched.length + " فيديوهات") +
          " في فصل «" + chs[i].name + "»");
      }
      break;
    }
    if (!recs.length) {
      recs.push(ov.done === ov.lessons ? "خلّص كل الدروس المتاحة — تمام كده" : "ماشي في الترتيب، كمّل الدرس الجاي");
    }

    return {
      student: student,
      overall: ov,
      chapters: chs,
      weak: weak,
      recommendations: recs,
      watchMinutes: watchMinutes(progress),
      week: {
        minutes: watchMinutesSince(progress, week),
        exams: graded.length,
        quick: quickResults,
        avg: weekAvg,
        attempts: weekAttempts.slice(0, 8)
      },
      generatedAt: new Date(t).toISOString()
    };
  }

  /* ---------- التصحيح ---------- */

  function gradeExam(exam, answers) {
    var correct = 0;
    var total = 0;
    var detail = exam.questions.map(function (q, i) {
      if (q.open) {
        return { index: i, chosen: null, correctIndex: null, ok: null, open: true };
      }
      total++;
      var ok = answers[i] === q.a;
      if (ok) correct++;
      return { index: i, chosen: answers[i], correctIndex: q.a, ok: ok };
    });
    return {
      correct: correct,
      total: total,
      pct: total ? Math.round((correct / total) * 100) : 0,
      answers: answers,
      detail: detail
    };
  }

  var Core = {
    STORE_KEY: STORE_KEY,
    normalizePhone: normalizePhone,
    isValidMobile: isValidMobile,
    formatPhone: formatPhone,
    makeCode: makeCode,
    hash: hash,
    emptyState: emptyState,
    emptyProgress: emptyProgress,
    allChapters: allChapters,
    allLessons: allLessons,
    findLesson: findLesson,
    findChapterOfLesson: findChapterOfLesson,
    watchOf: watchOf,
    attemptsOf: attemptsOf,
    officialPct: officialPct,
    bestPct: bestPct,
    addAttempt: addAttempt,
    addWatch: addWatch,
    lessonState: lessonState,
    chapterState: chapterState,
    chaptersState: chaptersState,
    overall: overall,
    weakLessons: weakLessons,
    nextLesson: nextLesson,
    watchMinutes: watchMinutes,
    watchMinutesSince: watchMinutesSince,
    attemptsSince: attemptsSince,
    report: report,
    gradeExam: gradeExam
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Core;
  else root.Core = Core;
})(typeof window !== "undefined" ? window : globalThis);

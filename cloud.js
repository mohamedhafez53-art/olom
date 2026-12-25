/* طبقة السيرفر — بتشتغل بس لما window.OLOM_API يبقى متظبط في config.js.
   لو فاضي، المنصة بتشتغل محلي بالكامل زي الأول (من غير أي طلب شبكة). */
(function (root) {
  "use strict";

  var BASE = (root.OLOM_API || "").replace(/\/+$/, "");
  var TOKEN_KEY = "olom.token";

  function enabled() { return !!BASE; }

  function token() { return localStorage.getItem(TOKEN_KEY) || ""; }
  function setToken(t) {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function req(path, opts) {
    opts = opts || {};
    var headers = { "content-type": "application/json" };
    if (token()) headers.Authorization = "Bearer " + token();
    if (opts.teacherKey) headers["X-Teacher-Key"] = opts.teacherKey;
    return fetch(BASE + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) {
          var e = new Error((data && data.error) || "request_failed");
          e.status = r.status;
          e.data = data;
          throw e;
        }
        return data;
      });
    });
  }

  function online() { return typeof navigator === "undefined" ? true : navigator.onLine !== false; }

  var Cloud = {
    enabled: enabled,
    online: online,
    token: token,
    setToken: setToken,

    register: function (student) {
      if (!enabled()) return Promise.resolve(null);
      return req("/register", { method: "POST", body: student }).catch(function (e) { return { error: e.message, data: e.data }; });
    },
    verify: function (phone, code) {
      if (!enabled()) return Promise.resolve(null);
      return req("/verify", { method: "POST", body: { phone: phone, code: code } })
        .then(function (r) { if (r && r.token) setToken(r.token); return r; })
        .catch(function (e) { return { error: e.message, data: e.data }; });
    },
    login: function (phone, pin) {
      if (!enabled()) return Promise.resolve(null);
      return req("/login", { method: "POST", body: { phone: phone, pin: pin } })
        .then(function (r) { if (r && r.token) setToken(r.token); return r; })
        .catch(function (e) { return { error: e.message, data: e.data }; });
    },
    me: function () {
      if (!enabled() || !token()) return Promise.resolve(null);
      return req("/me").catch(function () { return null; });
    },
    attempt: function (payload) {
      if (!enabled() || !token()) return Promise.resolve(null);
      return req("/attempt", { method: "POST", body: payload }).catch(function () { return null; });
    },
    watch: function (payload) {
      if (!enabled() || !token()) return Promise.resolve(null);
      return req("/watch", { method: "POST", body: payload }).catch(function () { return null; });
    },
    report: function () {
      if (!enabled() || !token()) return Promise.resolve(null);
      return req("/report").then(function (r) { return r && r.report; }).catch(function () { return null; });
    },
    students: function (teacherKey) {
      if (!enabled()) return Promise.resolve(null);
      return req("/admin/students", { teacherKey: teacherKey }).catch(function (e) { return { error: e.message }; });
    },
    studentReport: function (phone, teacherKey) {
      if (!enabled()) return Promise.resolve(null);
      return req("/admin/student/" + encodeURIComponent(phone), { teacherKey: teacherKey })
        .then(function (r) { return r && r.report; }).catch(function () { return null; });
    }
  };

  root.Cloud = Cloud;
})(typeof window !== "undefined" ? window : globalThis);

/* إعدادات المنصة
   OLOM_API: لينك الـAPI لما السيرفر يبقى شغال. سيبها فاضية = المنصة محلية بالكامل. */
window.OLOM_API = "https://olom-api.mohamedhafez53.workers.dev";
/* وضع الاختبار المحلي: ?local=1 يخلي كل حاجة في المتصفح ومفيش أي كتابة على السيرفر */
if (/[?&]local=1(&|$)/.test(location.search)) window.OLOM_API = "";

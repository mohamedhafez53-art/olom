#!/usr/bin/env bash
# نشر منصة الدروس: قاعدة D1 + الجداول + الـWorker + ربط اللينك في config.js
# بيشتغل من GitHub Actions. محتاج سرّين: CF_API_TOKEN و CF_ACCOUNT_ID.
set -euo pipefail

# رقم الحساب مش سر — بنستخدم اللي معانا لو مش متحدد في البيئة.
CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-${CF_ACCOUNT_ID:-c2bcc0c96ccf3fc6a4bf3dc1156fc6e7}}"
export CLOUDFLARE_ACCOUNT_ID

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "::error::السر CLOUDFLARE_API_TOKEN مش متسجل — مفيش نشر خالص. ضيفه من Settings -> Secrets and variables -> Actions."
  exit 1
fi

DB_NAME="olom-db"
WORKER="olom-api"
API_URL_FILE="/tmp/api_url.txt"
rm -f "$API_URL_FILE"

echo "== أدوات"
node --version
npx --yes wrangler@3 --version

d1_id() {
  npx --yes wrangler@3 d1 list --json 2>/dev/null \
    | python3 -c "import json,sys
try:
    d=json.load(sys.stdin)
except Exception:
    d=[]
print(next((x.get('uuid','') for x in d if x.get('name')=='$DB_NAME'),''))"
}

echo "== قاعدة D1"
DB_ID="$(d1_id)"
if [ -z "$DB_ID" ]; then
  echo "بنعمل قاعدة $DB_NAME"
  npx --yes wrangler@3 d1 create "$DB_NAME" || true
  DB_ID="$(d1_id)"
fi
if [ -z "$DB_ID" ]; then
  echo "فشل إنشاء/قراءة قاعدة D1"; exit 1
fi
echo "database_id = $DB_ID"

python3 - "$DB_ID" <<'PY'
import re,sys
p='wrangler.toml'
s=open(p,encoding='utf-8').read()
s=re.sub(r'database_id\s*=\s*".*?"', f'database_id = "{sys.argv[1]}"', s)
open(p,'w',encoding='utf-8').write(s)
print('wrangler.toml اتظبط')
PY

# تأكيد إن الـdatabase_id اتكتب فعلاً - لو لسه placeholder يبقى النشر مش هينفع
if grep -q 'PUT_DATABASE_ID_HERE' wrangler.toml; then
  echo "::error::wrangler.toml لسه فيه PUT_DATABASE_ID_HERE - الـdatabase_id ماتكتبش، مفيش نشر."
  exit 1
fi
if ! grep -Eq 'database_id[[:space:]]*=[[:space:]]*"[0-9a-fA-F-]{32,36}"' wrangler.toml; then
  echo "::error::database_id في wrangler.toml مش بالشكل الصح - مفيش نشر."
  exit 1
fi

echo "== الجداول"
npx --yes wrangler@3 d1 execute "$DB_NAME" --remote --file=schema.sql -y

echo "== نشر الـWorker"
npx --yes wrangler@3 deploy 2>&1 | tee /tmp/deploy.log

URL="$(grep -Eo 'https://[a-z0-9-]+\.workers\.dev' /tmp/deploy.log | head -1)"
if [ -z "$URL" ]; then
  URL="$(npx --yes wrangler@3 deployments list 2>/dev/null | grep -Eo 'https://[a-z0-9-]+\.workers\.dev' | head -1 || true)"
fi
if [ -z "$URL" ]; then
  echo "مش لاقي لينك الـworkers.dev في مخرجات النشر"; exit 1
fi
echo "API = $URL"
echo "$URL" > "$API_URL_FILE"

echo "== فحص الصحة"
for i in 1 2 3 4 5 6; do
  if curl -fsS --max-time 20 "$URL/health" ; then echo; break; fi
  echo "محاولة $i لسه..." ; sleep 10
done

echo "== ربط اللينك في config.js"
python3 - "$URL" <<'PY'
import re,sys
url=sys.argv[1]
p='config.js'
s=open(p,encoding='utf-8').read()
new=re.sub(r'window\.OLOM_API\s*=\s*"[^"]*"', f'window.OLOM_API = "{url}"', s)
if new!=s:
    open(p,'w',encoding='utf-8').write(new)
    print('config.js اتحدّث')
else:
    print('config.js زي ما هو')
PY

if [ -n "${GITHUB_TOKEN:-}" ]; then
  git config user.name "olom-bot"
  git config user.email "actions@users.noreply.github.com"
  if ! git diff --quiet -- config.js wrangler.toml; then
    git add config.js wrangler.toml
    git commit -m "نشر تلقائي: لينك الـAPI في config.js"
    git push
    echo "الكوميت رجع للمستودع"
  else
    echo "مفيش تغيير في config.js"
  fi
fi

echo "تمام ✅  $URL"

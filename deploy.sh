#!/usr/bin/env bash
set -euo pipefail

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "::error::السر CLOUDFLARE_API_TOKEN مش موجود في المستودع (Settings > Secrets and variables > Actions)"
  exit 1
fi

npm i -g wrangler@3 >/dev/null 2>&1

if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  ACC=$(wrangler whoami 2>/dev/null | grep -oE '[0-9a-f]{32}' | head -1)
  if [ -z "$ACC" ]; then
    ACC=$(curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
      https://api.cloudflare.com/client/v4/accounts | jq -r '.result[0].id // empty')
  fi
  if [ -z "$ACC" ]; then echo "::error::مش قادر أحدد حساب Cloudflare من التوكن"; exit 1; fi
  export CLOUDFLARE_ACCOUNT_ID="$ACC"
fi
echo "الحساب: $CLOUDFLARE_ACCOUNT_ID"

DB_ID=$(wrangler d1 list --json | jq -r '[.[] | select(.name=="olom-db")][0].uuid // empty')
if [ -z "$DB_ID" ]; then
  wrangler d1 create olom-db --json > /tmp/db.json
  DB_ID=$(jq -r '.uuid' /tmp/db.json)
fi
echo "قاعدة البيانات: $DB_ID"
sed -i "s/PUT_DATABASE_ID_HERE/$DB_ID/" wrangler.toml

wrangler d1 execute olom-db --remote --yes --file=./schema.sql

wrangler deploy 2>&1 | tee /tmp/deploy.txt
API_URL=$(grep -oE 'https://[a-zA-Z0-9._-]+\.workers\.dev' /tmp/deploy.txt | head -1)
if [ -z "$API_URL" ]; then echo "::error::مش لاقي لينك الـWorker في ناتج النشر"; exit 1; fi
echo "لينك الـAPI: $API_URL"

sed -i "s|window.OLOM_API = \"[^\"]*\"|window.OLOM_API = \"$API_URL\"|" config.js
if git diff --quiet config.js; then
  echo "config.js مش محتاج تغيير"
  exit 0
fi
git config user.name "olom-bot"
git config user.email "actions@users.noreply.github.com"
git add config.js
git commit -m "ربط المنصة بالـAPI: $API_URL"
git push

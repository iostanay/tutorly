#!/bin/bash
# Diagnostic: lists recent Razorpay payment links created by Tutorly (test mode) → backend/razorpay-test.txt
cd "$(dirname "$0")/backend" || exit 1
KEY=$(grep '^RAZORPAY_KEY_ID=' .env | cut -d= -f2- | tr -d '[:space:]')
SEC=$(grep '^RAZORPAY_KEY_SECRET=' .env | cut -d= -f2- | tr -d '[:space:]')
{
  echo "date=$(date)"
  echo "--- payment links (newest first)"
  curl -sS -m 20 -u "$KEY:$SEC" "https://api.razorpay.com/v1/payment_links?count=5" | python3 -c "
import sys,json
d=json.load(sys.stdin)
for l in d.get('payment_links',[]):
    print(l.get('id'), l.get('status'), l.get('amount'), l.get('currency'), l.get('short_url'), l.get('notes'))
print('total:', len(d.get('payment_links',[])))"
} > razorpay-test.txt 2>&1
cat razorpay-test.txt; echo; echo "Saved to backend/razorpay-test.txt. You can close this window."

#!/bin/bash
# Creates the Tutorly Monthly/Yearly plans in your Razorpay account (keys from backend/.env),
# writes the plan ids + BILLING_PROVIDER=razorpay into backend/.env, then restarts the backend.
cd "$(dirname "$0")/backend" || exit 1
if [ ! -x .venv/bin/python ]; then echo "Run 'Start Tutorly.command' once first (it creates the Python environment)."; read -r -p "Press Enter to close."; exit 1; fi
.venv/bin/python scripts/razorpay_setup.py --write || { echo; echo "Setup failed (see above)."; read -r -p "Press Enter to close."; exit 1; }
echo
echo "Plans ready. Restarting the backend..."
exec "$(dirname "$0")/Start Tutorly.command"

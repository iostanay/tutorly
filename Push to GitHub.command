#!/bin/bash
# Pushes this folder to the private repo github.com/iostanay/tutorly (uses your Mac's saved GitHub login).
cd "$(dirname "$0")" || exit 1
{
  echo "date=$(date)"
  if [ ! -d .git ]; then git init -q -b main; fi
  git config user.name >/dev/null || git config user.name "Tanay Bhattacharjee"
  git config user.email >/dev/null || git config user.email "bhattacharjeetanay18@gmail.com"
  # never push these
  grep -q '^\.env$' .gitignore || printf '\n.env\n*.db\n*.db-wal\n*.db-shm\nrazorpay-test.txt\n*.tar.gz\n*.zip\n' >> .gitignore
  git add -A
  git -c commit.gpgsign=false commit -q -m "Tutorly: initial import for Render deploy" || echo "(nothing new to commit)"
  git remote get-url origin >/dev/null 2>&1 || git remote add origin https://github.com/iostanay/tutorly.git
  git push -u origin main 2>&1
  echo "exit=$?"
  git log --oneline -1
} > push-log.txt 2>&1
cat push-log.txt
echo; echo "Saved to push-log.txt. You can close this window."

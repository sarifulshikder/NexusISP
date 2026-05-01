#!/bin/bash
# scripts/git-push.sh - Auto push to GitHub
MSG=${1:-"🔄 NexusISP auto-update: $(date '+%Y-%m-%d %H:%M:%S')"}
git add -A
git commit -m "$MSG"
git push origin main
echo "✅ Pushed to GitHub!"

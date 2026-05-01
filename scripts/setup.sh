#!/bin/bash
# scripts/setup.sh - NexusISP Ubuntu 24.04 Setup Script

set -e
GREEN='\033[0;32m'
CYAN='\033[0;36m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${CYAN}"
echo "╔══════════════════════════════════════╗"
echo "║     ⚡  NexusISP Setup Script        ║"
echo "║     ISP Management System v1.0       ║"
echo "╚══════════════════════════════════════╝"
echo -e "${NC}"

# Check Node.js
if ! command -v node &> /dev/null; then
  echo -e "${CYAN}Installing Node.js 20...${NC}"
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo -e "${GREEN}✅ Node.js $(node -v) found${NC}"

# Install dependencies
echo -e "${CYAN}Installing npm packages...${NC}"
npm install

# Setup .env
if [ ! -f .env ]; then
  cp .env.example .env
  echo -e "${GREEN}✅ .env created — edit it with your settings${NC}"
fi

# Create data directory
mkdir -p data logs

# Setup Git hooks for auto-push
if [ -d .git ]; then
  cat > .git/hooks/post-commit << 'EOF'
#!/bin/bash
if [ "$AUTO_PUSH" = "true" ]; then
  git push origin main
fi
EOF
  chmod +x .git/hooks/post-commit
  echo -e "${GREEN}✅ Git auto-push hook installed${NC}"
fi

echo -e "${GREEN}"
echo "╔══════════════════════════════════════╗"
echo "║  ✅  NexusISP Ready!                 ║"
echo "║                                      ║"
echo "║  Run:  npm start                     ║"
echo "║  Dev:  npm run dev                   ║"
echo "║  URL:  http://localhost:3000         ║"
echo "║  Login: admin / admin123             ║"
echo "╚══════════════════════════════════════╝"
echo -e "${NC}"

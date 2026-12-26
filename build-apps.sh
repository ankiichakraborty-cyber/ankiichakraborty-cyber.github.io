#!/usr/bin/env bash
# Builds my other projects so each one runs at ankitachakraborty.in/apps/<name>/
set -euo pipefail
out="$PWD/_site"; work="$(mktemp -d)"; me=https://github.com/ankiichakraborty-cyber
rm -rf "$out"; mkdir -p "$out/apps"
cp index.html mood-meter.js "$out/"

get() { git clone -q --depth 1 "$me/$1.git" "$work/$1"; }

# Hash links (#/cart) let a page be refreshed on static hosting.
react() { # source folder, app name, extra packages
  cd "$1"
  npm ci --no-audit --no-fund
  if [ -n "${3:-}" ]; then npm install --no-audit --no-fund --no-save $3; fi
  { grep -rl "BrowserRouter" src || true; } | xargs -r sed -i 's/createBrowserRouter/createHashRouter/g; s/BrowserRouter/HashRouter/g'
  npx vite build --base="/apps/$2/" --outDir "$out/apps/$2" --emptyOutDir
  cd - >/dev/null
}

for repo in react-todo-app online-library ShoppyGlobe talentmatch-ai weather-app student-registration-system; do get "$repo"; done
react "$work/react-todo-app" todo
react "$work/online-library/online-library" library
react "$work/ShoppyGlobe/shoppy-globe" shoppyglobe "react-redux@9 @reduxjs/toolkit@2 react-router-dom@7 prop-types@15"

# Talent Match AI, changed to run without a server or sign-in.
node talentmatch-static.mjs "$work/talentmatch-ai"
cd "$work/talentmatch-ai"
rm -f pnpm-lock.yaml pnpm-workspace.yaml .npmrc postcss.config.mjs vite.config.ts
npm install --no-audit --no-fund react@19.2.6 react-dom@19.2.6 lucide-react@1 pdfjs-dist@6 mammoth@1 clsx@2 tailwind-merge@3 \
  class-variance-authority@0.7 radix-ui@1 @base-ui/react@1 tailwindcss@4.2.1 @tailwindcss/postcss@4.2.1 tw-animate-css@1 vite@8 @vitejs/plugin-react@6
npx vite build --config vite.static.mjs --base=/apps/talentmatch/ --outDir "$out/apps/talentmatch" --emptyOutDir
rm -f "$out/apps/talentmatch/talentmatch-logo.png"
cd - >/dev/null

cp -r "$work/weather-app/weather-app" "$out/apps/weather"
cp -r "$work/student-registration-system/student-registration-system" "$out/apps/students"
rm -f "$out"/apps/*/readme.md

# Skin Disease Classifier demo. The zip comes from export_web.py in that repository.
mkdir -p "$out/apps/skin"
unzip -q -o skin-results.zip -d "$out/apps/skin"
cp skin-demo.html "$out/apps/skin/index.html"
cp skin-cards.html "$out/apps/skin/cards.html"
cp skin-password.html "$out/apps/skin/password.html"
if [ -f skin-lock.json ]; then cp skin-lock.json "$out/apps/skin/lock.json"; fi
python3 -m venv "$work/py"
"$work/py/bin/pip" install -q onnx
"$work/py/bin/python" skin-features.py "$out/apps/skin/skin.onnx"

# A way back to the portfolio on every app, hidden when the app is shown inside the portfolio.
back='<a href="/#projects" style="position:fixed;left:12px;bottom:12px;z-index:9999;padding:10px 14px;border-radius:8px;background:#3a0a1e;color:#ffe3eb;font:600 15px system-ui,sans-serif;text-decoration:none">Back to portfolio</a><script>if(self!==top)document.currentScript.previousElementSibling.remove()</script><script data-goatcounter="https://ankitachakraborty.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>'
for page in "$out"/apps/*/index.html; do sed -i "s|</body>|$back</body>|" "$page"; grep -q "Back to portfolio" "$page"; done

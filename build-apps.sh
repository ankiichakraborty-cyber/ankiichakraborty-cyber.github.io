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

for repo in react-todo-app online-library ShoppyGlobe weather-app student-registration-system; do get "$repo"; done
react "$work/react-todo-app" todo
react "$work/online-library/online-library" library
react "$work/ShoppyGlobe/shoppy-globe" shoppyglobe "react-redux@9 @reduxjs/toolkit@2 react-router-dom@7 prop-types@15"
cp -r "$work/weather-app/weather-app" "$out/apps/weather"
cp -r "$work/student-registration-system/student-registration-system" "$out/apps/students"
rm -f "$out"/apps/*/readme.md

# A way back to the portfolio on every app, hidden when the app is shown inside the portfolio.
back='<a href="/#projects" style="position:fixed;left:12px;bottom:12px;z-index:9999;padding:10px 14px;border-radius:8px;background:#3a0a1e;color:#ffe3eb;font:600 15px system-ui,sans-serif;text-decoration:none">Back to portfolio</a><script>if(self!==top)document.currentScript.previousElementSibling.remove()</script>'
for page in "$out"/apps/*/index.html; do sed -i "s|</body>|$back</body>|" "$page"; grep -q "Back to portfolio" "$page"; done

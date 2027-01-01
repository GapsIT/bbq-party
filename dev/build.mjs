import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, 'style.css'), 'utf8');
const body = readFileSync(join(here, 'body.html'), 'utf8');
const jsDir = join(here, 'js');
// Only top-level parts in dev/js (sorted by name — the numeric prefix is the
// evaluation order). Backups and tooling live in other folders on purpose.
const jsFiles = readdirSync(jsDir, { withFileTypes: true })
  .filter((d) => d.isFile() && d.name.endsWith('.js'))
  .map((d) => d.name)
  .sort();
const js = jsFiles.map((f) => `\n/* ==================== ${f} ==================== */\n${readFileSync(join(jsDir, f), 'utf8')}`).join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#0a0914">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="BBQ Party">
<link rel="manifest" href="data:application/manifest+json,${encodeURIComponent(JSON.stringify({
  name: 'GAPS IT BBQ Party', short_name: 'BBQ Party', display: 'fullscreen', orientation: 'any',
  background_color: '#0a0914', theme_color: '#0a0914', start_url: '.',
}))}">
<meta name="description" content="Campfire BBQ — a cozy multiplayer BBQ party world with camping, a party jukebox, mini-games and New Year's Eve fireworks. Play from a computer or a phone.">
<title>Campfire BBQ — New Year's Eve Party</title>
<style>
${css}
</style>
</head>
<body>
${body}
<script src="https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js"></script>
<script>
  window.__bbqBooted = false;
  setTimeout(function () {
    if (!window.__bbqBooted) {
      var el = document.getElementById('landingMsg');
      if (el) {
        el.textContent = 'Still loading… If this message stays, check your internet connection (Three.js loads from a CDN) and reload the page.';
        el.classList.remove('hidden');
      }
    }
  }, 9000);
</script>
<script type="module">
${js}
</script>
</body>
</html>
`;

writeFileSync(join(here, '..', 'index.html'), html, 'utf8');
console.log(`Built index.html (${(html.length / 1024).toFixed(1)} KB) from ${jsFiles.length} JS parts.`);

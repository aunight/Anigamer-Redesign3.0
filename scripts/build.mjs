import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { transform as esbuildTransform } from 'esbuild';

const root = process.cwd();
// Minify release artifacts (extension bundles and the userscript body) so the
// 1 MB content.js, 810 KB ui-repairs.css and ~2 MB userscript ship smaller
// without changing runtime behaviour. Source files stay readable; tests eval
// src, not dist. Set ANI_NO_MINIFY=1 to keep the unminified output
// for debugging. Cross-file communication goes through globalThis.*
// properties and there are no inline HTML handlers, so identifier mangling
// cannot break a reference.
const MINIFY = !process.env.ANI_NO_MINIFY;
const minifyJs = async code => MINIFY
  ? (await esbuildTransform(code, { loader: 'js', minify: true, target: 'chrome121', charset: 'utf8' })).code
  : code;
const minifyCss = async code => MINIFY
  ? (await esbuildTransform(code, { loader: 'css', minify: true, charset: 'utf8' })).code
  : code;
const source = path.join(root, 'src');
const out = path.join(root, 'dist');
// Userscript @resource files are served from the main branch (audit #12),
// the same branch @downloadURL/@updateURL already track, so src and the
// built userscript land in a single commit. Trade-off vs pinning a commit
// hash: raw.githubusercontent caches for a few minutes after a push, and a
// resource-only change reaches installed scripts on their next resource
// refresh without a version bump. Inlining instead is not an option: the
// CSS/JSON/image resources total ~2 MB on top of the script body, over
// Greasy Fork's 2 MB limit. Bump the version whenever a resource change
// must land in lockstep with script changes.
const externalResources = {
  ani_catalog: 'studio-catalog.json',
  ani_profiles: 'studio-profiles.json',
  ani_directory_icons: 'studio-directory-icons.json',
  ani_logos: 'studio-logos.json',
  ani_content_css: 'content.css',
  ani_effects_css: 'effects.css',
  ani_settings_css: 'settings-ui.css',
  ani_hero_css: 'hero-banner.css',
  ani_dashboard_css: 'home-dashboard.css',
  ani_repairs_css: 'ui-repairs.css',
};
// Brand images (audit #9): extension loads them via
// web_accessible_resources + runtime.getURL; userscript via @resource +
// GM_getResourceURL. Resource names derive from the file name.
const assetFiles = fs.readdirSync(path.join(source, 'assets')).sort();
const assetResourceName = (file) => 'ani_asset_' + file.replace(/[^a-zA-Z0-9]+/g, '_');
// A built userscript references the resources as they exist on main, so
// uncommitted resource changes would silently ship a script whose CSS/JSON
// does not match the source it was built from. Refuse, unless the caller
// explicitly wants a local preview build.
if (!process.env.ANI_ALLOW_DIRTY_RESOURCES) {
  const resourcePaths = [
    ...Object.values(externalResources).map((file) => 'src/' + file),
    'src/assets',
  ];
  const dirty = execFileSync(
    'git',
    ['status', '--porcelain', '--', ...resourcePaths],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  ).trim();
  if (dirty) {
    throw new Error(
      'Uncommitted @resource files would not match the userscript:\n' +
        dirty +
        '\nCommit them first, or set ANI_ALLOW_DIRTY_RESOURCES=1 for a local preview build.',
    );
  }
}
const version = JSON.parse(
  fs.readFileSync(path.join(source, 'manifest.json'), 'utf8'),
).version;
// src/motion.css is the committed source (Animate.css 4.1.1 subset,
// license header retained in the file); no animate.css dependency.
const motionCss = fs.readFileSync(path.join(source,'motion.css'),'utf8');
const blackBars = fs.readFileSync(path.join(source, 'black-bars.js'), 'utf8');
const entryCss = motionCss + '\n' + fs.readFileSync(path.join(source, 'page-entry.css'), 'utf8');
const favicon = 'data:image/png;base64,' + fs.readFileSync(path.join(source, 'icon-32.png')).toString('base64');
const entryScript = fs.readFileSync(path.join(source, 'page-entry.js'), 'utf8')
  .replace('__ANI_FAVICON_URL__', favicon);
const renderer = fs.readFileSync(
  path.join(source, 'ambient-renderer.js'),
  'utf8',
);
const workOrigin = fs.readFileSync(path.join(source, 'work-origin.js'), 'utf8');
const episodeData = fs.readFileSync(path.join(source, 'episode-data.js'), 'utf8');
const opencc = fs.readFileSync(path.join(root, 'node_modules/opencc-js/dist/umd/cn2t.js'), 'utf8');
const rawCatalogData = JSON.parse(fs.readFileSync(path.join(source, 'studio-catalog.json'), 'utf8'));
const rawProfileData = JSON.parse(fs.readFileSync(path.join(source, 'studio-profiles.json'), 'utf8'));
const studioCatalogSource = fs.readFileSync(path.join(source, 'studio-catalog.js'), 'utf8');
const creditsStart = studioCatalogSource.indexOf('const normalizeStudioName');
const creditsEnd = studioCatalogSource.indexOf('const studioIconPaths');
if (creditsStart < 0 || creditsEnd <= creditsStart) {
  throw new Error('Unable to extract studio credits helpers from src/studio-catalog.js');
}
const compactCatalog = rawCatalogData.map(([id, videoSn, title, , , , , , names]) => [id, videoSn, title, names]);
const compactProfiles = Object.fromEntries(
  Object.entries(rawProfileData).map(([name, info]) => [name, [info?.[0] || '']]),
);
const studioCredits =
  `let studioCatalogDataCache;\n` +
  `const getStudioCatalogData = () => (studioCatalogDataCache ??= ${JSON.stringify(compactCatalog)});\n` +
  `let studioProfileDataCache;\n` +
  `const getStudioProfileData = () => (studioProfileDataCache ??= ${JSON.stringify(compactProfiles)});\n` +
  studioCatalogSource.slice(creditsStart, creditsEnd);
const studioCatalog = studioCatalogSource
  .replace('STUDIO_CATALOG_DATA', () => JSON.stringify(rawCatalogData))
  .replace('STUDIO_PROFILE_DATA', () => JSON.stringify(rawProfileData))
  .replace('STUDIO_DIRECTORY_ICON_DATA', () => fs.readFileSync(path.join(source, 'studio-directory-icons.json'), 'utf8'))
  .replace('STUDIO_LOGO_DATA', () => fs.readFileSync(path.join(source, 'studio-logos.json'), 'utf8'));
const userscriptStudioCatalog = studioCatalogSource
  .replace('STUDIO_CATALOG_DATA', "JSON.parse(readResource('ani_catalog'))")
  .replace('STUDIO_PROFILE_DATA', "JSON.parse(readResource('ani_profiles'))")
  .replace('STUDIO_DIRECTORY_ICON_DATA', "JSON.parse(readResource('ani_directory_icons'))")
  .replace('STUDIO_LOGO_DATA', "JSON.parse(readResource('ani_logos'))");
const endingAudio = fs.readFileSync(path.join(source, 'ending-audio.js'), 'utf8');
const core = studioCatalog + "\n" + workOrigin + "\n" + opencc + "\n;" + episodeData + "\n" +
  fs.readFileSync(path.join(source, 'fetch-gate.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'hero-banner.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'home-dashboard.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'lens-switch.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'topbar-bridge.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'continue-preview-player.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'content.js'), 'utf8') +
  '\n' +
  fs.readFileSync(path.join(source, 'enhancements.js'), 'utf8');
const settingsModule = fs.readFileSync(
  path.join(source, 'settings.js'),
  'utf8',
);
const key = 'aniAmbientSettingsV1';
const bridge = `
const listeners=new Set();
let cached={};
const emit=(oldValue,newValue)=>{
  const changes={};
  for(const key of Object.keys(newValue))if(oldValue[key]!==newValue[key])changes[key]={oldValue:oldValue[key],newValue:newValue[key]};
  for(const listener of listeners)listener(changes,'sync');
};
globalThis.AniAmbientStorage={
  get(defaults,callback){Promise.resolve(GM_getValue('${key}',{})).then(saved=>{cached={...defaults,...saved};callback(cached);});},
  set(values){const before=cached;cached={...cached,...values};return Promise.resolve(GM_setValue('${key}',cached)).then(()=>emit(before,cached));},
  onChanged:{addListener(listener){listeners.add(listener);}}
};
if(typeof GM_addValueChangeListener==='function')GM_addValueChangeListener('${key}',(_key,oldValue,newValue,remote)=>{if(remote){cached=newValue||{};emit(oldValue||{},cached);}});
`;
const metadata = `// ==UserScript==
// @name         動畫瘋沉浸重製版 3.0｜Anigamer-Redesign 3.0
// @namespace    https://ani.gamer.com.tw/ani-ambientlight
// @author       秋夜
// @version      ${version}
// @description  動畫瘋環境光與沉浸重製介面：毛玻璃播放器、開場液態波紋、首頁足跡熱力圖＆天氣實況（靈感改作自 Hinataragi/anigamer-ambilight、jiuyang5354/bilibili-margin 與 GreatUI）。非官方。
// @homepageURL  https://github.com/aunight/Anigamer-Redesign3.0
// @supportURL   https://github.com/aunight/Anigamer-Redesign3.0/issues
// @downloadURL  https://raw.githubusercontent.com/aunight/Anigamer-Redesign3.0/main/userscript/ani-ambilight.user.js
// @updateURL    https://raw.githubusercontent.com/aunight/Anigamer-Redesign3.0/main/userscript/ani-ambilight.meta.js
// @license      MIT
// @match        https://ani.gamer.com.tw/*
// @run-at       document-start
// @inject-into  content
// @require      https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/umd/cn2t.js
${Object.entries(externalResources).map(([name, file]) => `// @resource     ${name} https://raw.githubusercontent.com/aunight/Anigamer-Redesign3.0/main/src/${file}`).join('\n')}
${assetFiles.map((file) => `// @resource     ${assetResourceName(file)} https://raw.githubusercontent.com/aunight/Anigamer-Redesign3.0/main/src/assets/${file}`).join('\n')}
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      truth.bahamut.com.tw
// @connect      gnn.gamer.com.tw
// @connect      p2.bahamut.com.tw
// @connect      i2.bahamut.com.tw
// @connect      acg.gamer.com.tw
// @connect      buy.gamer.com.tw
// @connect      cal.syoboi.jp
// @connect      ja.wikipedia.org
// @connect      api.bgm.tv
// @connect      graphql.anilist.co
// @connect      api.aniskip.com
// @connect      api.mymemory.translated.net
// @connect      www.aniplex.co.jp
// @connect      www.linetv.tw
// @connect      www.youtube.com
// @connect      myanimelist.net
// @connect      api.gamer.com.tw
// @connect      bahamut.akamaized.net
// @connect      wall.gamer.com.tw
// @connect      api.open-meteo.com
// @connect      geocoding-api.open-meteo.com
// @connect      ipwho.is
// @grant        GM_addStyle
// @grant        GM_getResourceText
// @grant        GM_getResourceURL
// ==/UserScript==
`;
const license = fs.readFileSync(path.join(source, 'LICENSE'), 'utf8') + '\n' + fs.readFileSync(path.join(source, 'LICENSE.bilibili-margin'), 'utf8') + '\n' + fs.readFileSync(path.join(source, 'FONT-AWESOME-NOTICE.txt'), 'utf8');
// 保留多行 CSS，讓安裝後的完整腳本也能閱讀與修改。
const styleLiteral =
  '`' +
  (await minifyCss(fs.readFileSync(path.join(source, 'enhancements.css'), 'utf8'))).replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${') +
  '`';
const userscriptCore = core.replace(studioCatalog, userscriptStudioCatalog).replace(opencc, '');
// Keep a stable DOM marker so installed scripts replace the older local
// preview on this development browser, instead of running two renderers.
const legacyGuard = `const reserve=()=>{if(!document.documentElement)return false;const marker=document.createElement('meta');marker.name='anigamer-ambilight-userscript';marker.dataset.aniPreview='installed';marker.dataset.aniV1='installed';document.documentElement.append(marker);return true;};if(!reserve()){const observer=new MutationObserver(()=>{if(reserve())observer.disconnect();});observer.observe(document,{childList:true,subtree:true});}`;
const bundled =
  metadata +
  `\n/*! Inspired by WesselKroos/youtube-ambilight and iceorange-dev/bilibili-ambilight.\nhttps://github.com/WesselKroos/youtube-ambilight\nhttps://github.com/iceorange-dev/bilibili-ambilight\n${license}\n*/\n(()=>{\n'use strict';\n// 一、避免與舊版開發預覽重複執行\n${legacyGuard}\nGM_addStyle(${JSON.stringify(await minifyCss(entryCss))});\n${entryScript}\n${endingAudio}\n// 三、主題與設定介面樣式（於 document-start 預先注入以消除切換閃爍）\nconst readResource=(name)=>GM_getResourceText(name)||'';\nglobalThis.AniUserscriptAssetUrl=(file)=>{try{return GM_getResourceURL('ani_asset_'+file.replace(/[^a-zA-Z0-9]+/g,'_'));}catch{return '';}};
GM_addStyle(['ani_content_css','ani_effects_css','ani_settings_css','ani_hero_css','ani_dashboard_css','ani_repairs_css'].map(readResource).join('\\n') + '\\n' + ${styleLiteral});\nconst start=()=>{\n// 二、使用者設定儲存\n${bridge}\n// 四、設定定義與表單\n${settingsModule}\n// 五、黑條辨識\n${blackBars}\n// 六、光暈渲染\n${renderer}\n// 七、頁面整合與生命週期\n${userscriptCore}\nGM_registerMenuCommand('設定',()=>document.querySelector('.ani-view-settings')?.click());\n};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();\n})();\n`;
const userscriptLimit = 2_000_000;
let userscript;
if (MINIFY) {
  // Minify only the code body: the ==UserScript== metadata header and the
  // license comment stay byte-identical, so attribution and the @resource
  // URLs are untouched.
  const bodyMarker = '*/\n(()=>{';
  const markerAt = bundled.indexOf(bodyMarker);
  if (markerAt < 0) throw new Error('Userscript body marker not found; refusing to minify.');
  userscript = bundled.slice(0, markerAt + 2) + (await minifyJs(bundled.slice(markerAt + 2)));
} else {
  userscript = bundled;
}
const userscriptSize = Buffer.byteLength(userscript, 'utf8');
if (userscriptSize > userscriptLimit) {
  throw new Error(`Userscript is ${userscriptSize} bytes and exceeds Greasy Fork’s 2 MB limit.`);
}
// The committed userscript is the distribution artifact (@downloadURL
// points at it), so the build writes it in place; CI fails if a rebuild
// differs from what is committed.
const userscriptDir = path.join(root, 'userscript');
fs.mkdirSync(userscriptDir, { recursive: true });
fs.writeFileSync(path.join(userscriptDir, 'ani-ambilight.user.js'), userscript);
fs.writeFileSync(path.join(userscriptDir, 'ani-ambilight.meta.js'), metadata);

const extension = path.join(out, 'extension');
fs.mkdirSync(extension, { recursive: true });
// Copy list derives from the manifest (content scripts, icons, popup,
// web-accessible resources) so adding a file there is the only edit;
// extras are files the manifest cannot name, generated files are written
// below instead of copied.
const manifest = JSON.parse(fs.readFileSync(path.join(source, 'manifest.json'), 'utf8'));
const generatedFiles = new Set(['studio-catalog.js', 'studio-credits.js', 'opencc.js', 'hero-cache-worker.js']);
const copyFiles = new Set([
  'manifest.json',
  ...manifest.content_scripts.flatMap((entry) => [...(entry.js || []), ...(entry.css || [])]),
  ...Object.values(manifest.icons),
  manifest.action.default_popup,
  ...manifest.web_accessible_resources.flatMap((entry) => entry.resources),
  'black-bars.js',
  'popup.js',
  'popup.css',
  'FONT-AWESOME-NOTICE.txt',
  'LICENSE.youtube-ambilight',
  'LICENSE.bilibili-ambilight',
  'LICENSE.bilibili-margin',
  'LICENSE',
]);
for (const file of copyFiles) {
  if (generatedFiles.has(file) || file.startsWith('assets/')) continue;
  fs.copyFileSync(path.join(source, file), path.join(extension, file));
}
fs.cpSync(path.join(source, 'assets'), path.join(extension, 'assets'), { recursive: true });
fs.writeFileSync(path.join(extension, 'studio-catalog.js'), studioCatalog);
fs.writeFileSync(path.join(extension, 'studio-credits.js'), studioCredits);
fs.writeFileSync(
  path.join(extension, 'opencc.js'),
  opencc + "\n;document.dispatchEvent(new Event('ani-opencc-ready'));\n",
);
fs.writeFileSync(path.join(extension, 'hero-cache-worker.js'), workOrigin + '\n' + episodeData + '\n' + fs.readFileSync(path.join(source, 'hero-cache-worker.js'), 'utf8'));
fs.cpSync(path.join(root, 'node_modules/opencc-js/LICENSES'), path.join(extension, 'opencc-licenses'), { recursive: true });
// Minify the extension bundles in place; Firefox inherits them via cpSync below.
if (MINIFY) {
  for (const file of fs.readdirSync(extension, { recursive: true })) {
    const target = path.join(extension, file);
    if (!fs.statSync(target).isFile()) continue;
    if (file.endsWith('.js')) fs.writeFileSync(target, await minifyJs(fs.readFileSync(target, 'utf8')));
    else if (file.endsWith('.css')) fs.writeFileSync(target, await minifyCss(fs.readFileSync(target, 'utf8')));
  }
}
// Firefox 暫時載入版共用原始碼，僅調整瀏覽器專用的 manifest 欄位。
const firefox = path.join(out, 'extension-firefox');
fs.cpSync(extension, firefox, { recursive: true });
const firefoxManifest = JSON.parse(
  fs.readFileSync(path.join(firefox, 'manifest.json'), 'utf8'),
);
delete firefoxManifest.minimum_chrome_version;
delete firefoxManifest.version_name;
firefoxManifest.background = { scripts: ['hero-cache-worker.js'] };
firefoxManifest.browser_specific_settings = {
  gecko: {
    id: 'anigamer-ambilight@hinataragi',
    strict_min_version: '128.0',
    data_collection_permissions: { required: ['none'] },
  },
};
fs.writeFileSync(
  path.join(firefox, 'manifest.json'),
  JSON.stringify(firefoxManifest, null, 2),
);
console.log(
  'Built userscript, Chromium extension and Firefox temporary extension.',
);

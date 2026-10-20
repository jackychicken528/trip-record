// Rebuild the selected front-facing main-type icon reference.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRANSPORT_ICON_GLYPHS, renderTransportIconSvg } from '../../src/lib/transportIcons.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const glyphs = Object.entries(TRANSPORT_ICON_GLYPHS);
const card = ([id, glyph]) => `<article class="type" data-icon="${glyph.key}"><div class="large">${renderTransportIconSvg(glyph.key, 52)}</div><strong>${glyph.name}</strong><span class="english">${glyph.en}</span><div class="sizes">${[16, 20, 24].map(size => `<span>${renderTransportIconSvg(glyph.key, size)}<small>${size}</small></span>`).join('')}</div></article>`;
const html = `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A · 主類型正面圖示</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e6eae7;font-family:"Noto Sans TC",system-ui,sans-serif;color:#233d37}.board{width:1040px;margin:20px auto;background:#fbfcf9;padding:32px 36px 24px;border:1px solid #dbe3dc;border-radius:20px}header{display:flex;align-items:center;gap:18px;padding-bottom:22px;border-bottom:1px solid #dce4de}.letter{font:700 29px system-ui,sans-serif;display:grid;place-items:center;background:#254b3f;color:#fff;width:58px;height:58px;border-radius:15px;flex:none}h1{margin:0;font-size:25px;font-weight:650}p{font-size:14px;color:#53695e;margin:6px 0 0}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:22px 0}.type{display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f1f5ef;border:1px solid #dce6dc;border-radius:13px;padding:20px 10px 14px;gap:7px;color:#245346}.large{height:52px;display:flex;align-items:center}.type strong{font-size:17px;font-weight:550;margin-top:3px}.english{font:12px system-ui,sans-serif;color:#53695e}.sizes{display:flex;gap:22px;align-items:end;margin-top:8px}.sizes>span{display:flex;flex-direction:column;align-items:center;gap:5px}.sizes small{font:10px system-ui,sans-serif;color:#53695e}footer{display:flex;align-items:center;justify-content:space-between;gap:16px}footer>span{font-size:12px;color:#53695e}.dark{display:flex;align-items:center;gap:16px;background:#17382e;border-radius:10px;padding:15px 18px;color:#d7eee0}.dark small{font-size:11px;white-space:nowrap}svg{display:block;flex:none}@media(max-width:700px){.board{width:calc(100% - 24px);margin:12px;padding:20px 14px;border-radius:16px}header{gap:12px}.letter{width:44px;height:44px;font-size:24px}h1{font-size:20px}p{font-size:12px}.grid{gap:8px}.type{padding:16px 4px 12px}.large svg{width:42px;height:42px}.type strong{font-size:15px}.english{font-size:10px;text-align:center;min-height:24px;padding:0 3px}.sizes{gap:9px}.sizes small{font-size:9px}footer{flex-direction:column;align-items:stretch}.dark{flex-wrap:wrap;justify-content:center;gap:13px}.dark small{width:100%;text-align:center}}
</style></head><body><section class="board" id="main-types"><header><span class="letter">A</span><div><h1>主類型・統一正面圖示</h1><p>九種主類型；子類型沿用主類型圖示，保留各自顏色。</p></div></header><div class="grid">${glyphs.map(card).join('')}</div><footer><span>相同顏色比較輪廓・16 / 20 / 24 px</span><div class="dark">${glyphs.map(([, glyph]) => renderTransportIconSvg(glyph.key, 24)).join('')}<small>深色背景</small></div></footer></section></body></html>`;

// These are generated outputs owned by this script, not application assets.
await rm(path.join(root, 'svg'), { recursive: true, force: true });
await rm(path.join(root, 'rail-services.html'), { force: true });
await mkdir(path.join(root, 'svg', 'outline'), { recursive: true });
for (const [id, glyph] of glyphs) {
  const accessible = renderTransportIconSvg(glyph.key).replace('aria-hidden="true"', `role="img" aria-label="${glyph.name}"`);
  await writeFile(path.join(root, 'svg', 'outline', `${id}.svg`), accessible + '\n');
}
await writeFile(path.join(root, 'preview.html'), html);
await writeFile(path.join(root, 'manifest.json'), JSON.stringify({
  status: 'selected', appliedToApp: true, selectedStyle: 'outline', perspective: 'front', scope: 'main-types', viewBox: '0 0 24 24',
  glyphs: glyphs.map(([id, { name, en, key }]) => ({ id, name, en, key })),
}, null, 2) + '\n');
console.log(`Generated ${glyphs.length} main-type SVGs and preview.html`);

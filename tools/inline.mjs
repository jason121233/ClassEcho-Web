/**
 * 把 Vite 产出的 CSS / JS 内联进 index.html。
 *
 * GitHub Pages 的 CDN 在部分地区会偶发 503；课堂回声又只有一个 JS chunk，
 * 内联后首屏只依赖一个 HTML 请求，少一个资源就少一次被打断的机会。
 * 代价是 HTML 约 300KB（gzip 约 95KB），课堂场景可以接受。
 */
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');
const indexPath = path.join(dist, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');

const cssTag = html.match(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
const jsTag = html.match(/<script[^>]+type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!cssTag || !jsTag) {
  console.error('inline: 找不到 CSS 或 JS 标签，保持原样');
  process.exit(0);
}

const readAsset = (href) => {
  const file = path.join(dist, href.replace(/^\.\//, '').replace(/^\//, ''));
  return fs.readFileSync(file, 'utf8');
};

const css = readAsset(cssTag[1]);
const js = readAsset(jsTag[1]).replace(/<\/script/gi, '<\\/script');

html = html.replace(cssTag[0], () => `<style>\n${css}\n</style>`);
html = html.replace(jsTag[0], () => `<script type="module">\n${js}\n</script>`);
fs.writeFileSync(indexPath, html);
console.log(`inline: index.html ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB（CSS + JS 已内联）`);

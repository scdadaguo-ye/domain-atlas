import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from '../site/build.mjs';

test('官网：站内链接都有文件，能点的概念都有词条', () => {
  const out = mkdtempSync(join(tmpdir(), 'site-'));
  build(out);
  for (const page of ['index.html', 'zh/index.html']) {
    const html = readFileSync(join(out, page), 'utf8');
    for (const name of ['style.css', 'main.js']) assert.match(html, new RegExp(`${name}\\?v=[0-9a-f]{8}"`)); // 防止旧缓存配新页面
    for (const [, url] of html.matchAll(/(?:href|src)="(?!https?:)([^"#?]*)[^"]*"/g)) {
      const file = join(out, page, '..', url);
      assert.ok(existsSync(/(^|\/)$/.test(url) ? join(file, 'index.html') : file), `${page} → ${url}`);
    }
    const all = attr => new Set([...html.matchAll(new RegExp(`data-${attr}="([^"]+)"`, 'g'))].map(m => m[1]));
    assert.equal(all('entry').size, 9);
    assert.deepEqual([...all('key')].filter(k => !all('entry').has(k)), []);
    assert.doesNotMatch(html, /undefined|\[object/);
  }
});

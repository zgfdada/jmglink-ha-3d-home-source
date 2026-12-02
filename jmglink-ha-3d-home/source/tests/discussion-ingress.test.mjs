import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../apps/web/src/app/discussion-dialog.jsx', import.meta.url), 'utf8');
const api = source.match(/<discussion-board\s+api="([^"]+)"/)?.[1];

for (const mount of ['/', '/api/hassio_ingress/test-session/']) {
  test(`建议板请求保留应用挂载路径 ${mount}`, () => {
    assert.ok(api, '对话框必须指定本地讨论代理');
    const page = new URL(mount, 'https://ha.example');
    for (const suffix of ['/profile', '?offset=30', '', '/topic?offset=0&filter=op', '/topic/replies', '/attachments/file']) {
      const request = new URL(api + suffix, page);
      assert.equal(request.pathname + request.search, mount + 'api/resource-center/discussions' + suffix);
    }
  });
}

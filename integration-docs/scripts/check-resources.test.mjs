import assert from 'node:assert/strict';
import test from 'node:test';

import { findResources, imageOriginError } from './check-resources.mjs';

test('findResources collects Markdown and HTML images', () => {
  const { images } = findResources(
    '![step](https://download.flashcat.cloud/a.png "title")\n<img width="600" src="https://docs-cdn.flashcat.cloud/b.png" />',
  );
  assert.deepEqual(images, ['https://download.flashcat.cloud/a.png', 'https://docs-cdn.flashcat.cloud/b.png']);
});

test('findResources ignores URLs inside code', () => {
  const { images, links } = findResources(
    '```\n![x]({{$imageURL}})\nwget https://download.flashcat.cloud/x.sh\n```\n`[a](https://download.flashcat.cloud/y.sh)`',
  );
  assert.deepEqual(images, []);
  assert.deepEqual(links, []);
});

test('findResources keeps only file links on packaged hosts', () => {
  const { links } = findResources(
    [
      '[template](https://flashduty-public.oss-cn-beijing.aliyuncs.com/flashduty-error-workflow.json)',
      '<a href="https://download.flashcat.cloud/flashduty/integration/nagios/flashduty.cfg">cfg</a>',
      '[docs](https://docs.flashduty.com/zh/on-call)',
      '[vendor](https://example.com/agent.zip)',
      '[page](https://download.flashcat.cloud/flashduty/)',
    ].join('\n'),
  );
  assert.deepEqual(links, [
    'https://flashduty-public.oss-cn-beijing.aliyuncs.com/flashduty-error-workflow.json',
    'https://download.flashcat.cloud/flashduty/integration/nagios/flashduty.cfg',
  ]);
});

test('imageOriginError rejects images that private deployments cannot package', () => {
  assert.equal(imageOriginError('https://download.flashcat.cloud/a.png'), '');
  assert.match(imageOriginError('https://example.com/a.png'), /must be an https URL/);
  assert.match(imageOriginError('http://download.flashcat.cloud/a.png'), /must be an https URL/);
  assert.equal(imageOriginError('/images/a.png'), 'is not an absolute URL');
});

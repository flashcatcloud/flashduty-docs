import { pathToFileURL } from 'node:url';

// Private deployments download every image and every file link on these hosts into the console at build time,
// so a broken one fails that build. Keep this list in sync with the console's offline packaging hosts.
export const RESOURCE_HOSTS = new Set([
  'download.flashcat.cloud',
  'download.flashduty.com',
  'docs-cdn.flashcat.cloud',
  'docs-cdn.flashduty.com',
  'fcpub-1301667576.cos.ap-nanjing.myqcloud.com',
  'static.flashcat.cloud',
  'static.flashduty.com',
  'flashduty-public.oss-cn-beijing.aliyuncs.com',
]);

// URLs inside code are sample text for the reader, not resources the page loads.
function stripCode(markdown) {
  return markdown.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');
}

function isFileLink(url) {
  try {
    const { protocol, hostname, pathname } = new URL(url);
    return protocol === 'https:' && RESOURCE_HOSTS.has(hostname) && /\.[a-z0-9]+$/i.test(pathname);
  } catch {
    return false;
  }
}

/** Lists the images a document displays and the files it links to on our hosts. */
export function findResources(markdown) {
  const text = stripCode(markdown);
  const images = [
    ...[...text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)].map((match) => match[1]),
    ...[...text.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]),
  ];
  // Every inline destination, so a link that wraps an image (`[![icon](a.png)](b.zip)`) yields both URLs.
  const links = [...text.matchAll(/\]\(\s*<?([^)\s>]+)/g)].map((match) => match[1]).filter(isFileLink);
  return { images, links };
}

/** Returns why an image URL cannot be packaged, or an empty string when its origin is allowed. */
export function imageOriginError(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'https:' && RESOURCE_HOSTS.has(hostname)) return '';
  } catch {
    return 'is not an absolute URL';
  }
  return `must be an https URL on ${[...RESOURCE_HOSTS].join(', ')}`;
}

const MAX_BYTES = 10 * 1024 * 1024;

// Same limits as the console packaging: redirects must stay on the listed hosts and the body must fit in 10 MiB.
async function fetchOnce(url, expectImage) {
  const signal = AbortSignal.timeout(20_000);
  let current = new URL(url);
  for (let redirects = 0; redirects <= 5; redirects++) {
    const response = await fetch(current, {
      redirect: 'manual',
      signal,
      // The CDNs reject hotlinked requests that carry no console referrer.
      headers: { Referer: 'https://console.flashduty.com/' },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      current = new URL(response.headers.get('location') || '', current);
      if (current.protocol !== 'https:' || !RESOURCE_HOSTS.has(current.hostname)) {
        return `redirects to ${current.origin}, which is not a packaged host`;
      }
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return `HTTP ${response.status}`;
    }
    if (expectImage && !(response.headers.get('content-type') || '').startsWith('image/')) {
      await response.body?.cancel();
      return `content-type ${response.headers.get('content-type') || 'missing'}`;
    }
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) return 'is larger than 10 MiB';
    }
    return '';
  }
  return 'too many redirects';
}

async function fetchError(url, expectImage) {
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetchOnce(url, expectImage);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  return lastError;
}

export async function checkResources(documents) {
  const errors = [];
  const pending = new Map();
  for (const [locale, docs] of Object.entries(documents)) {
    for (const [key, markdown] of Object.entries(docs)) {
      const { images, links } = findResources(markdown);
      for (const url of images) {
        const originError = imageOriginError(url);
        if (originError) errors.push(`${locale}: ${key} image ${url} ${originError}`);
        else pending.set(url, { image: true, where: [...(pending.get(url)?.where || []), `${locale}: ${key}`] });
      }
      for (const url of links) {
        const entry = pending.get(url);
        pending.set(url, { image: entry?.image || false, where: [...(entry?.where || []), `${locale}: ${key}`] });
      }
    }
  }

  const queue = [...pending.entries()];
  const workers = Array.from({ length: 6 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [url, { image, where }] = item;
      const error = await fetchError(url, image);
      if (error) errors.push(`${where[0]} ${image ? 'image' : 'file link'} ${url}: ${error}`);
    }
  });
  await Promise.all(workers);
  return { errors, checked: pending.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const load = async (locale) => (await import(new URL(`../dist/esm/${locale}.js`, import.meta.url))).default;
  const { errors, checked } = await checkResources({ zh: await load('zh'), en: await load('en') });
  if (errors.length > 0) {
    console.error(errors.sort().join('\n'));
    process.exit(1);
  }
  console.log(`Resource check passed: ${checked} images and file links are reachable.`);
}

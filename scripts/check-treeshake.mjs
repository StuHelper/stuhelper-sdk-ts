import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import ts from 'typescript'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(rootDir, 'dist')

const forbiddenGlobals = new Set([
  'window',
  'document',
  'HTMLElement',
  'localStorage',
  'sessionStorage',
  'wx',
])

const globalContainerNames = new Set(['globalThis', 'self', 'global'])

function isGlobalContainerExpr(expr) {
  return expr !== undefined && ts.isIdentifier(expr) && globalContainerNames.has(expr.text)
}

function bindingSourceIsGlobalContainer(bindingPattern) {
  const parent = bindingPattern.parent
  if (ts.isVariableDeclaration(parent)) {
    return isGlobalContainerExpr(parent.initializer)
  }
  if (ts.isBindingElement(parent)) {
    return bindingSourceIsGlobalContainer(parent.parent)
  }
  return false
}

export function findForbiddenGlobalIdentifiers(filePath, sourceText) {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS)
  const hits = []
  const visit = (node) => {
    // Catch bracket lookups on globalThis/self/global such as globalThis["wx"] or globalThis["window"].
    if (
      ts.isElementAccessExpression(node)
      && isGlobalContainerExpr(node.expression)
      && ts.isStringLiteralLike(node.argumentExpression)
      && forbiddenGlobals.has(node.argumentExpression.text)
    ) {
      const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
      hits.push(`${filePath}:${line + 1}:${character + 1} (${node.expression.text}["${node.argumentExpression.text}"])`)
    }

    // Catch object destructuring directly from globalThis/self/global: const { document: dom } = globalThis; const { wx } = globalThis.
    if (
      ts.isBindingElement(node)
      && ts.isObjectBindingPattern(node.parent)
      && bindingSourceIsGlobalContainer(node.parent)
    ) {
      const prop = node.propertyName ?? node.name
      const propName = ts.isIdentifier(prop) || ts.isStringLiteralLike(prop) ? prop.text : undefined
      if (propName && forbiddenGlobals.has(propName)) {
        const { line, character } = sf.getLineAndCharacterOfPosition(prop.getStart(sf))
        hits.push(`${filePath}:${line + 1}:${character + 1} (destructured ${propName} from global)`)
      }
    }

    if (ts.isIdentifier(node) && forbiddenGlobals.has(node.text)) {
      const parent = node.parent
      const isGlobalContainerAccess =
        ts.isPropertyAccessExpression(parent)
        && parent.name === node
        && isGlobalContainerExpr(parent.expression)

      // Shorthand property `{ window }` reads the free identifier `window`, so NEVER exclude it!
      const isBenignPropertyOrBinding =
        !isGlobalContainerAccess
        && (
          (ts.isPropertyAssignment(parent) && parent.name === node)
          || (ts.isMethodDeclaration(parent) && parent.name === node)
          || (ts.isPropertyAccessExpression(parent) && parent.name === node)
          || (ts.isParameter(parent) && parent.name === node)
          || (ts.isVariableDeclaration(parent) && parent.name === node)
          || (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node))
        )

      if (!isBenignPropertyOrBinding) {
        const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
        hits.push(`${filePath}:${line + 1}:${character + 1} (${node.text})`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return hits
}

async function bundleCode(entryCode) {
  const result = await build({
    stdin: {
      contents: entryCode,
      resolveDir: rootDir,
      loader: 'js',
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    treeShaking: true,
    legalComments: 'none',
    write: false,
    metafile: true,
  })
  const output = result.outputFiles[0]
  assert(output, 'Expected bundled output')
  return { code: output.text, inputs: Object.keys(result.metafile.inputs) }
}

async function main() {
  assert(fs.existsSync(distDir), 'Build dist/ before running check-treeshake')

  // 1. Published package files must ship dist/ only and never include contracts/ or OpenAPI specs.
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.files, ['dist'], 'package.json "files" must ship only ["dist"] so OpenAPI specs are not packed into distributed tarballs')
  assert.equal(pkg.sideEffects, false, 'package.json must set "sideEffects": false for ESM tree-shaking')

  // 2. Ensure no OpenAPI spec blobs exist in dist/ and no host-agnostic emitted module references browser/wx globals.
  const browserTransportPath = path.join(distDir, 'transport', 'browser.js')
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      assert(
        !entry.name.endsWith('.openapi.json') && !entry.name.endsWith('.openapi.yaml'),
        `OpenAPI spec must not be emitted into dist/: ${full}`,
      )
      if (entry.name.endsWith('.js') && full !== browserTransportPath) {
        const hits = findForbiddenGlobalIdentifiers(full, fs.readFileSync(full, 'utf8'))
        assert.equal(hits.length, 0, `Host-agnostic module references forbidden host global(s):\n${hits.join('\n')}`)
      }
    }
  }
  walk(distDir)

  // 3. Self-check detector against known evasion patterns (bare global, globalThis.window, globalThis["wx"], shorthand, destructuring).
  for (const snippet of [
    'window.location',
    'globalThis.window',
    'globalThis["wx"]',
    'const o = { window }',
    'const { document: dom } = globalThis',
    'const { wx } = globalThis',
  ]) {
    const hits = findForbiddenGlobalIdentifiers('probe.js', snippet)
    assert(hits.length > 0, `Host global detector failed to catch: ${snippet}`)
  }

  // 4. Tree-shaking checks: importing a focused subpath must not pull in unrelated dependencies or domains.
  const errorsBundle = await bundleCode(`import { ApiError } from './dist/errors.js'; console.log(new ApiError('forbidden'));`)
  assert(!errorsBundle.inputs.some((file) => file.includes('valibot')), 'errors subpath pulled in valibot')
  assert(!errorsBundle.inputs.some((file) => file.includes('openapi-fetch')), 'errors subpath pulled in openapi-fetch')
  assert(!errorsBundle.inputs.some((file) => file.includes('batshit')), 'errors subpath pulled in batshit')
  assert(!errorsBundle.inputs.some((file) => file.includes('query-core')), 'errors subpath pulled in query-core')

  const queryKeysBundle = await bundleCode(`import { queryKeys } from './dist/query-keys.js'; console.log(queryKeys.catalog.directory({ principalId: 'u1', schoolId: 's1' }));`)
  assert(!queryKeysBundle.inputs.some((file) => file.includes('valibot')), 'query-keys subpath pulled in valibot')
  assert(!queryKeysBundle.inputs.some((file) => file.includes('openapi-fetch')), 'query-keys subpath pulled in openapi-fetch')
  assert(!queryKeysBundle.inputs.some((file) => file.includes('batshit')), 'query-keys subpath pulled in batshit')
  assert(!queryKeysBundle.code.includes('QueryClient'), 'importing only queryKeys retained QueryClient code')

  const catalogDomainBundle = await bundleCode(`import { createCatalogDomain } from './dist/domains/catalog.js'; console.log(createCatalogDomain);`)
  assert(!catalogDomainBundle.inputs.some((file) => file.includes('dist/domains/billing.js')), 'catalog domain pulled in billing domain')
  assert(!catalogDomainBundle.inputs.some((file) => file.includes('dist/domains/admin.js')), 'catalog domain pulled in admin domain')

  const capacityBundle = await bundleCode(`import { formatBytes, parseQuotaBytes } from './dist/domains/capacity.js'; console.log(formatBytes('en-US', parseQuotaBytes('1', 'GB') ?? 0));`)
  assert(!capacityBundle.inputs.some((file) => file.includes('valibot')), 'capacity subpath pulled in valibot')
  assert(!capacityBundle.inputs.some((file) => file.includes('openapi-fetch')), 'capacity subpath pulled in openapi-fetch')
  assert(!capacityBundle.inputs.some((file) => file.includes('query-core')), 'capacity subpath pulled in query-core')
  assert(!capacityBundle.inputs.some((file) => file.includes('batshit')), 'capacity subpath pulled in batshit')

  const storageCapacityBundle = await bundleCode(`import { formatBytes, parseQuotaBytes } from './dist/domains/storage.js'; console.log(formatBytes('en-US', parseQuotaBytes('1', 'GB') ?? 0));`)
  assert(storageCapacityBundle.code.length < 3000, `storage capacity tree-shake bundle too large: ${storageCapacityBundle.code.length} bytes`)
  assert(!storageCapacityBundle.code.includes('safeParse'), 'storage capacity re-export retained valibot safeParse code')
  assert(!storageCapacityBundle.code.includes('createApiClient'), 'storage capacity re-export retained openapi-fetch transport code')

  // 5a. Runtime smoke test simulating iOS WeChat Mini Program (zero DOM, wx, Fetch globals, TextEncoder, or TextDecoder).
  const minimalHostSmoke = `
    delete globalThis.TextEncoder;
    delete globalThis.TextDecoder;
    delete globalThis.fetch;
    delete globalThis.Request;
    delete globalThis.Response;
    delete globalThis.Headers;
    const assert = (await import('node:assert/strict')).default;
    const { createScopedQueryClient, queryKeys, resetAccountCache } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'query-keys.js')).href)});
    const { parseWith, policyReasonSchema } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'validators.js')).href)});
    const { createWechatTransport } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'transport', 'wechat.js')).href)});
    const { HttpClient } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'transport', 'index.js')).href)});
    assert.equal(parseWith(policyReasonSchema, '调整选课高峰配额'), '调整选课高峰配额');
    const qc = createScopedQueryClient();
    qc.setQueryData(queryKeys.catalog.object({ principalId: 'u1', schoolId: 's1' }, 'c1'), { id: 'c1' });
    await resetAccountCache(qc);
    assert.equal(qc.getQueryCache().getAll().length, 0);
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      request(opts) {
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ id: 'c1' }),
        });
      },
    });
    const res = await new HttpClient(transport).json('/api/v1/ping', (v) => v);
    assert.equal(res.id, 'c1');
  `
  execFileSync(process.execPath, ['--input-type=module', '-e', minimalHostSmoke], { stdio: 'inherit' })

  // 5b. Runtime smoke test for typed openapi-fetch domain clients when ALL Fetch & encoder globals are absent.
  const noFetchSmoke = `
    delete globalThis.TextEncoder;
    delete globalThis.TextDecoder;
    delete globalThis.fetch;
    delete globalThis.Request;
    delete globalThis.Response;
    delete globalThis.Headers;
    delete globalThis.FormData;
    delete globalThis.File;
    const assert = (await import('node:assert/strict')).default;
    const { createWechatTransport } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'transport', 'wechat.js')).href)});
    const { createCatalogDomain } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'domains', 'catalog.js')).href)});
    const { createMediaDomain } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'domains', 'media.js')).href)});
    const { createSdkClient } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'domains', 'client.js')).href)});
    let uploadedBytes = null;
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      request(opts) {
        if (opts.method === 'PUT' && opts.data instanceof ArrayBuffer) {
          uploadedBytes = Array.from(new Uint8Array(opts.data));
          opts.success({ statusCode: 200, header: { 'Content-Type': 'application/json' }, data: '{}' });
          return;
        }
        if (opts.url.endsWith('/bom')) {
          opts.success({
            statusCode: 200,
            header: { 'Content-Type': 'application/json' },
            data: new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]).buffer,
          });
          return;
        }
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ id: 'c1', school_id: 's1', kind: 'course', name: '中文', status: 'active', revision: 1 }),
        });
      },
    });
    const catalog = createCatalogDomain({ transport });
    const tupleHeaders = new Headers([['X-Review-Text-Encoding', 'v1']]);
    assert.equal(tupleHeaders.get('x-review-text-encoding'), 'v1');
    const fd = new FormData();
    fd.append('a', '1');
    fd.append('b', '2');
    fd.append('a', '3');
    fd.append('file', new Blob([new Uint8Array([0xff, 0x80, 0x61])], { type: 'application/octet-stream' }), 'attachment.bin');
    assert.deepEqual([...fd.entries()].map(([k]) => k), ['a', 'b', 'a', 'file']);
    const namedBlob = fd.get('file');
    assert.equal(namedBlob.name, 'attachment.bin');
    assert.deepEqual(Array.from(new Uint8Array(await namedBlob.arrayBuffer())), [0xff, 0x80, 0x61]);
    const media = createMediaDomain({ transport });
    await media.PUT('/api/v1/media/uploads/{id}/content', {
      params: { path: { id: 'u1' } },
      headers: { 'Content-Type': 'application/octet-stream' },
      body: namedBlob,
      bodySerializer: (b) => b,
    });
    assert.deepEqual(uploadedBytes, [0xff, 0x80, 0x61]);
    const typed = await catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } } });
    assert.equal(typed.data?.name, '中文');
    const blobRes = await catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } }, parseAs: 'blob' });
    assert.ok(blobRes.data && blobRes.data.size > 0);
    const streamRes = await catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } }, parseAs: 'stream' });
    assert.ok(streamRes.data !== null);
    const bufRes = await catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } }, parseAs: 'arrayBuffer' });
    const decoded = new Uint8Array(bufRes.data);
    assert.ok(decoded.length > 0);
    const sdk = createSdkClient({ transport, client: 'wechat_miniprogram' });
    const sdkTyped = await sdk.catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } } });
    assert.equal(sdkTyped.data?.name, '中文');
  `
  execFileSync(process.execPath, ['--input-type=module', '-e', noFetchSmoke], { stdio: 'inherit' })

  // 5c. Runtime smoke test keeping native Request/Blob while removing File/FormData so WebIDL BodyInit preserves binary bytes.
  const nativeRequestNoFileSmoke = `
    void globalThis.Request;
    delete globalThis.FormData;
    delete globalThis.File;
    const assert = (await import('node:assert/strict')).default;
    const { createWechatTransport } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'transport', 'wechat.js')).href)});
    const { createMediaDomain } = await import(${JSON.stringify(pathToFileURL(path.join(distDir, 'domains', 'media.js')).href)});
    let uploadedBytes = null;
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      request(opts) {
        uploadedBytes = opts.data instanceof ArrayBuffer ? Array.from(new Uint8Array(opts.data)) : null;
        opts.success({ statusCode: 200, header: { 'Content-Type': 'application/json' }, data: '{}' });
      },
    });
    const media = createMediaDomain({ transport });
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array([0xff, 0x80, 0x61])], { type: 'application/octet-stream' }), 'attachment.bin');
    const namedBlob = fd.get('file');
    assert.equal(namedBlob.name, 'attachment.bin');
    assert.deepEqual(Array.from(new Uint8Array(await namedBlob.arrayBuffer())), [0xff, 0x80, 0x61]);
    await media.PUT('/api/v1/media/uploads/{id}/content', {
      params: { path: { id: 'u1' } },
      headers: { 'Content-Type': 'application/octet-stream' },
      body: namedBlob,
      bodySerializer: (b) => b,
    });
    assert.deepEqual(uploadedBytes, [0xff, 0x80, 0x61]);

    // Cross-realm Blob simulation (e.g. same-origin iframe Blob where instanceof globalThis.Blob is false).
    const foreignBlob = new Blob([new Uint8Array([0xff, 0x80, 0x61])], { type: 'application/octet-stream' });
    globalThis.Blob = class ForeignRealmBlob {};
    assert.equal(foreignBlob instanceof globalThis.Blob, false);
    const fdCross = new FormData();
    fdCross.set('file', foreignBlob, 'iframe.bin');
    const namedForeignBlob = fdCross.get('file');
    assert.equal(namedForeignBlob.name, 'iframe.bin');
    assert.equal('name' in foreignBlob, false);
    assert.deepEqual(Array.from(new Uint8Array(await namedForeignBlob.arrayBuffer())), [0xff, 0x80, 0x61]);
    uploadedBytes = null;
    await media.PUT('/api/v1/media/uploads/{id}/content', {
      params: { path: { id: 'u2' } },
      headers: { 'Content-Type': 'application/octet-stream' },
      body: namedForeignBlob,
      bodySerializer: (b) => b,
    });
    assert.deepEqual(uploadedBytes, [0xff, 0x80, 0x61]);
  `
  execFileSync(process.execPath, ['--input-type=module', '-e', nativeRequestNoFileSmoke], { stdio: 'inherit' })

  console.log('PASS: ESM tree-shaking, package files, encoder-free host runtime, and host-agnostic checks passed')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}

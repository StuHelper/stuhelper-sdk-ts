// Synchronizes provider OpenAPI contracts and generated TypeScript definitions from
// committed provider HEAD revisions into contracts/ and src/generated/, recording
// 40-character git commit SHAs and SHA-256 digests in contracts/<name>.source.json.
//
// Usage:
//   node scripts/sync-contracts.mjs --check
//   node scripts/sync-contracts.mjs <workspace-dir> [module ...]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import openapiTS, { astToString } from 'openapi-typescript'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const modules = {
  platform: {
    repo: 'platform',
    files: {
      'contracts/platform.openapi.yaml': 'contracts/platform.openapi.yaml',
      'sdk/platform.gen.ts': 'src/generated/platform.gen.ts',
      'contracts/client-cases.json': 'contracts/client-cases.json',
    },
  },
  'platform-admin': {
    repo: 'platform',
    files: {
      'contracts/admin.openapi.json': 'contracts/platform-admin.openapi.json',
      'sdk/admin.gen.ts': 'src/generated/platform-admin.gen.ts',
    },
  },
  'platform-eligibility': {
    repo: 'platform',
    files: {
      'contracts/eligibility.openapi.json': 'contracts/platform-eligibility.openapi.json',
      'sdk/eligibility.gen.ts': 'src/generated/platform-eligibility.gen.ts',
    },
  },
  'platform-policy': {
    repo: 'platform',
    files: {
      'contracts/policy.openapi.json': 'contracts/platform-policy.openapi.json',
      'sdk/policy.gen.ts': 'src/generated/platform-policy.gen.ts',
    },
  },
  session: {
    repo: 'backend',
    files: {
      'contracts/session.openapi.json': 'contracts/session.openapi.json',
      'sdk/session.gen.ts': 'src/generated/session.gen.ts',
    },
  },
  legal: {
    repo: 'backend',
    files: {
      'contracts/legal.openapi.json': 'contracts/legal.openapi.json',
      'sdk/legal/legal.gen.ts': 'src/generated/legal.gen.ts',
    },
  },
  catalog: {
    repo: 'catalog',
    files: {
      'contracts/catalog.openapi.json': 'contracts/catalog.openapi.json',
      'sdk/catalog.gen.ts': 'src/generated/catalog.gen.ts',
    },
  },
  reviews: {
    repo: 'reviews',
    files: {
      'contracts/reviews.openapi.json': 'contracts/reviews.openapi.json',
      'sdk/reviews.gen.ts': 'src/generated/reviews.gen.ts',
    },
  },
  resources: {
    repo: 'resources',
    files: {
      'contracts/resources.openapi.json': 'contracts/resources.openapi.json',
      'sdk/resources.gen.ts': 'src/generated/resources.gen.ts',
    },
  },
  profiles: {
    repo: 'profiles',
    files: {
      'contracts/profiles.openapi.json': 'contracts/profiles.openapi.json',
      'sdk/profiles.gen.ts': 'src/generated/profiles.gen.ts',
    },
  },
  storage: {
    repo: 'storage',
    files: {
      'contracts/storage.openapi.json': 'contracts/storage.openapi.json',
      'sdk/storage.gen.ts': 'src/generated/storage.gen.ts',
    },
  },
  media: {
    repo: 'storage',
    files: {
      'media/contracts/media.openapi.json': 'contracts/media.openapi.json',
      'media/sdk/media.gen.ts': 'src/generated/media.gen.ts',
    },
  },
  contribution: {
    repo: 'storage',
    files: {
      'contribution/contracts/contribution.openapi.json': 'contracts/contribution.openapi.json',
      'contribution/sdk/contribution.gen.ts': 'src/generated/contribution.gen.ts',
    },
  },
  moderation: {
    repo: 'services',
    files: {
      'moderation/contracts/moderation.openapi.json': 'contracts/moderation.openapi.json',
      'moderation/sdk/moderation.gen.ts': 'src/generated/moderation.gen.ts',
    },
  },
  notifications: {
    repo: 'services',
    files: {
      'notifications/contracts/notifications.openapi.json': 'contracts/notifications.openapi.json',
      'notifications/sdk/notifications.gen.ts': 'src/generated/notifications.gen.ts',
    },
  },
  favorites: {
    repo: 'services',
    files: {
      'favorites/contracts/favorites.openapi.json': 'contracts/favorites.openapi.json',
      'favorites/sdk/favorites.gen.ts': 'src/generated/favorites.gen.ts',
    },
  },
  'information-query': {
    repo: 'services',
    files: {
      'informationquery/contracts/information-query.openapi.json': 'contracts/information-query.openapi.json',
      'informationquery/sdk/information-query.gen.ts': 'src/generated/information-query.gen.ts',
    },
  },
  search: {
    repo: 'services',
    files: {
      'search/contracts/search.openapi.json': 'contracts/search.openapi.json',
      'search/sdk/search.gen.ts': 'src/generated/search.gen.ts',
    },
  },
  groups: {
    repo: 'groups',
    files: {
      'contracts/groups.openapi.json': 'contracts/groups.openapi.json',
      'sdk/groups.gen.ts': 'src/generated/groups.gen.ts',
    },
  },
  'open-platform': {
    repo: 'open-platform',
    files: {
      'contracts/open-platform.openapi.json': 'contracts/open-platform.openapi.json',
      'sdk/open-platform.gen.ts': 'src/generated/open-platform.gen.ts',
    },
  },
  verification: {
    repo: 'verification',
    files: {
      'contracts/verification.openapi.yaml': 'contracts/verification.openapi.yaml',
      'sdk/verification.gen.ts': 'src/generated/verification.gen.ts',
      'contracts/verification-cases.json': 'contracts/verification-cases.json',
    },
  },
  'qq-binding': {
    repo: 'verification',
    files: {
      'qqbinding/contracts/qq-binding.openapi.json': 'contracts/qq-binding.openapi.json',
      'qqbinding/sdk/qq-binding.gen.ts': 'src/generated/qq-binding.gen.ts',
    },
  },
  billing: {
    repo: 'billing',
    files: {
      'contracts/billing.openapi.json': 'contracts/billing.openapi.json',
      'sdk/billing.gen.ts': 'src/generated/billing.gen.ts',
    },
  },
  guard: {
    repo: 'guard',
    files: {
      'contracts/guard.openapi.json': 'contracts/guard.openapi.json',
      'sdk/guard.gen.ts': 'src/generated/guard.gen.ts',
    },
  },
  community: {
    repo: 'community',
    files: {
      'contracts/community.openapi.json': 'contracts/community.openapi.json',
      'sdk/community.gen.ts': 'src/generated/community.gen.ts',
    },
  },
}

const digest = (content) => crypto.createHash('sha256').update(content).digest('hex')
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args])

function parseContractVersion(contractPath, text) {
  if (contractPath.endsWith('.json')) {
    return JSON.parse(text)?.info?.version
  }
  const match = /\n {2}version:\s*['"]?([^'"\n]+)/.exec(text)
  return match?.[1]?.trim()
}

async function verifyGeneratedTypes(directory, name, contractLocal, genLocal) {
  const ast = await openapiTS(pathToFileURL(path.join(directory, contractLocal)))
  const expectedBody = astToString(ast)
  const actual = fs.readFileSync(path.join(directory, genLocal), 'utf8')
  const strippedActual = actual.replace(/^\/\*\*[\s\S]*?\*\/\s*/u, '')
  assert.equal(
    strippedActual,
    expectedBody,
    `${name}: ${genLocal} drifted from ${contractLocal}; regenerate provider SDK before syncing`,
  )
}

export async function verifyAllSnapshots(directory = rootDir) {
  const contractsDir = path.join(directory, 'contracts')
  assert(fs.existsSync(contractsDir), 'Missing contracts/ directory')
  const entries = fs.readdirSync(contractsDir)
  const sourceFiles = new Set(entries.filter((file) => file.endsWith('.source.json')))
  const contractFiles = entries.filter((file) => /\.openapi\.(?:json|ya?ml)$/.test(file))

  for (const contractFile of contractFiles) {
    const sourceFile = contractFile.replace(/\.openapi\.[^.]+$/, '.source.json')
    assert(sourceFiles.has(sourceFile), `Missing source record for ${contractFile}`)
  }

  for (const [name, spec] of Object.entries(modules)) {
    const sourceFile = `${name}.source.json`
    assert(sourceFiles.delete(sourceFile), `Missing source record: contracts/${sourceFile}`)
    const source = JSON.parse(fs.readFileSync(path.join(contractsDir, sourceFile), 'utf8'))
    assert.equal(source.repository, `StuHelper/stuhelper-${spec.repo}`, `${name}: repository mismatch`)
    assert.match(source.revision, /^[0-9a-f]{40}$/, `${name}: invalid 40-char revision`)
    assert.deepEqual(source.files, spec.files, `${name}: file mapping mismatch`)
    const expectedSha = Object.fromEntries(
      Object.values(spec.files).map((localFile) => [
        localFile,
        digest(fs.readFileSync(path.join(directory, localFile))),
      ]),
    )
    assert.deepEqual(source.sha256, expectedSha, `${name}: sha256 mismatch`)
    const [contractLocal, genLocal] = Object.values(spec.files)
    const version = parseContractVersion(contractLocal, fs.readFileSync(path.join(directory, contractLocal), 'utf8'))
    assert.equal(source.version, version, `${name}: version mismatch`)
    await verifyGeneratedTypes(directory, name, contractLocal, genLocal)
  }

  assert.equal(sourceFiles.size, 0, `Undeclared source records: ${[...sourceFiles].join(', ')}`)
  return Object.keys(modules).length
}

async function verifyGeneratedContent(name, contractPath, contractBytes, genLocal, genBytes) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stuhelper-openapi-verify-'))
  try {
    const tempContract = path.join(tempDir, path.basename(contractPath))
    fs.writeFileSync(tempContract, contractBytes)
    const ast = await openapiTS(pathToFileURL(tempContract))
    const expectedBody = astToString(ast)
    const strippedActual = genBytes.toString('utf8').replace(/^\/\*\*[\s\S]*?\*\/\s*/u, '')
    assert.equal(
      strippedActual,
      expectedBody,
      `${name}: ${genLocal} drifted from ${contractPath}; regenerate provider SDK before syncing`,
    )
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

async function syncFromWorkspace(workspaceDir, selected) {
  const targets = selected.length > 0 ? selected : Object.keys(modules)
  const prepared = []

  // Phase 1: load and validate ALL selected modules before writing any file to disk.
  for (const name of targets) {
    const spec = modules[name]
    if (!spec) throw new Error(`Unknown module: ${name}`)
    const checkout = path.resolve(workspaceDir, spec.repo)
    if (git(checkout, 'status', '--porcelain', '--', ...Object.keys(spec.files)).toString().trim()) {
      throw new Error(`Provider files have uncommitted changes: ${checkout}`)
    }
    const revision = git(checkout, 'rev-parse', 'HEAD').toString().trim()
    const staged = new Map()
    const sha256 = {}
    for (const [providerFile, localFile] of Object.entries(spec.files)) {
      const content = git(checkout, 'show', `${revision}:${providerFile}`)
      staged.set(localFile, content)
      sha256[localFile] = digest(content)
    }
    const [contractLocal, genLocal] = Object.values(spec.files)
    const contractBytes = staged.get(contractLocal)
    const genBytes = staged.get(genLocal)
    const version = parseContractVersion(contractLocal, contractBytes.toString('utf8'))
    if (!version) throw new Error(`Contract has no info.version: ${contractLocal}`)
    await verifyGeneratedContent(name, contractLocal, contractBytes, genLocal, genBytes)
    prepared.push({
      name,
      revision,
      version,
      staged,
      record: {
        repository: `StuHelper/stuhelper-${spec.repo}`,
        revision,
        version,
        files: spec.files,
        sha256,
      },
    })
  }

  // Phase 2: commit all validated modules to disk with rollback on any I/O failure.
  const backups = new Map()
  const created = []
  try {
    for (const item of prepared) {
      const writes = [
        ...item.staged.entries(),
        [`contracts/${item.name}.source.json`, `${JSON.stringify(item.record, null, 2)}\n`],
      ]
      for (const [localFile, content] of writes) {
        const target = path.join(rootDir, localFile)
        if (!backups.has(target)) {
          if (fs.existsSync(target) && fs.statSync(target).isFile()) {
            backups.set(target, fs.readFileSync(target))
          } else if (!fs.existsSync(target)) {
            created.push(target)
          }
        }
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, content)
      }
      console.log(`${item.name}: ${item.revision} ${item.version}`)
    }
  } catch (error) {
    // Delete newly created files FIRST so space is freed on ENOSPC before restoring backups.
    for (const target of created) {
      try { fs.rmSync(target, { force: true }) } catch { /* best-effort rollback */ }
    }
    // Restore shrinking files before growing ones and retry failed restores so freed space is reused on ENOSPC.
    let remaining = [...backups.entries()].sort(([pathA, priorA], [pathB, priorB]) => {
      const delta = (p, buf) => {
        try { return buf.length - fs.statSync(p).size } catch { return 0 }
      }
      return delta(pathA, priorA) - delta(pathB, priorB)
    })
    for (let pass = 0; pass < 3 && remaining.length > 0; pass++) {
      const nextRemaining = []
      for (const [target, prior] of remaining) {
        try { fs.writeFileSync(target, prior) } catch { nextRemaining.push([target, prior]) }
      }
      if (nextRemaining.length === remaining.length) break
      remaining = nextRemaining
    }
    throw error
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [first, ...rest] = process.argv.slice(2)
  if (first === '--check') {
    const count = await verifyAllSnapshots(rootDir)
    console.log(`PASS: verified ${count} contract snapshots and openapi-typescript outputs`)
  } else if (first) {
    await syncFromWorkspace(first, rest)
  } else {
    throw new Error('Usage: node scripts/sync-contracts.mjs --check | <workspace-dir> [module ...]')
  }
}

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const distDir = path.join(rootDir, 'dist')
const tscBin = path.join(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')

fs.rmSync(distDir, { recursive: true, force: true })
execFileSync(tscBin, ['-p', 'tsconfig.build.json'], {
  cwd: rootDir,
  stdio: 'inherit',
})

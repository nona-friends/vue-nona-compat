#!/usr/bin/env node
import { buildApplication } from './build.mjs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { mkdir, mkdtemp, copyFile, chmod, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { tmpdir } from 'node:os'

const [entry, output, flag] = process.argv.slice(2)
if (!entry || !output || (flag && flag !== '--elf')) {
  throw Error('Usage: vue-nona-build <entry.js> <output.js|output> [--elf]')
}
if (!flag) {
  await buildApplication(entry, output)
} else {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw Error('Native build requires Linux x64')
  const directory = await mkdtemp(resolve(tmpdir(), 'vue-nona-'))
  try {
    const source = resolve(directory, 'app.js')
    await buildApplication(entry, source)
    const script = fileURLToPath(new URL('./elf.sh', import.meta.url))
    const result = spawnSync('bash', [script, source, 'gui'], {cwd: directory, stdio:'inherit'})
    if (result.error) throw result.error
    if (result.status !== 0) throw Error('Nona build failed: ' + result.status)
    await mkdir(dirname(resolve(output)), {recursive:true})
    await copyFile(resolve(directory, 'out/native'), output)
    await chmod(output, 0o755)
  } finally {
    await rm(directory, {recursive:true, force:true})
  }
}

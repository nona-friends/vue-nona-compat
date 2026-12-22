import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { queryDocuments } from './documents.mjs'

const dir=await mkdtemp(join(tmpdir(), 'native-document-'))
try {
  await writeFile(join(dir,'bits.graphql'),'fragment Key on Item { id }')
  await writeFile(join(dir,'list.graphql'),'#import "./bits.graphql"\nquery List { items { ...Key } }')
  const result=await build({entryPoints:[join(dir,'list.graphql')],bundle:true,format:'esm',write:false,plugins:[queryDocuments()]})
  const {default:doc}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
  assert.equal(doc.name,'List')
  assert.match(doc.source,/fragment Key/)
  await writeFile(join(dir,'bad.graphql'),'# query NotAnOperation\n{ id }')
  await assert.rejects(build({entryPoints:[join(dir,'bad.graphql')],logLevel:'silent',bundle:true,write:false,plugins:[queryDocuments()]}),/bad\.graphql/)
  console.log('PASS named document, imported fragment and unsupported document diagnostics')
} finally {
  await rm(dir,{recursive:true,force:true})
}

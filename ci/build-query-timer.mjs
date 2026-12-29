import { buildApplication } from '../build.mjs'
import { nativeProfile } from '../options.mjs'
await buildApplication('ci/query-timer.js','out/query-timer.js',{
  options:nativeProfile({elements:['caption-label'],textContent:true})
})

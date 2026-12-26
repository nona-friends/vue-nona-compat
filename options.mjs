import { parse, compileTemplate, rewriteDefault } from '@vue/compiler-sfc'
import { parse as parseTemplate } from '@vue/compiler-dom'
import { readFile } from 'node:fs/promises'

// In a native host there is no browser default action or bubbling.
// Accept those modifiers only if an adapter explicitly requests that policy.
export function nativeProfile({elements=[], attributes={}, ignore=[], nativeEvents=false,
  modifiers=[], styles} = {}) {
  const bindings = { show:'shown', ...attributes }
  const directiveTransforms = {}
  for (const [name, key] of Object.entries(bindings)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key) || ['innerHTML','outerHTML'].includes(key))
      throw Error('Unsafe host property '+key)
    directiveTransforms[name] = d => ({props:[{type:16, loc:d.loc,
      key:{ type:4, isStatic:true, content:key, constType:3, loc:d.loc },value:d.exp}]})
  }
  for (const name of ignore) directiveTransforms[name] = () => ({props:[]})
  // With no handler, guarding the browser default action has no native effect.
  const inertGuard = p => nativeEvents && p.name==='on' && !p.exp &&
    p.modifiers.some(m=>m.content==='prevent') &&
    p.modifiers.every(m=>['stop','prevent','self','exact'].includes(m.content))
  return {
    elements, styles, directiveTransforms, directives:Object.keys(directiveTransforms), inertGuard,
    modifiers:[...modifiers,...(nativeEvents ? ['stop','prevent','self'] : [])],
    transforms:[node => {
      if (!nativeEvents || node.type!==1) return
      node.props=node.props.filter(p=>{
        if (p.type!==7 || p.name!=='on' || !p.modifiers.length) return true
        if (inertGuard(p)) return false
        if (p.modifiers.some(m=>!['stop','prevent','self'].includes(m.content)))
          throw Error('Unsupported native event '+p.loc.source)
        p.modifiers=[]
        return Boolean(p.exp)
      })
    }]
  }
}

// Opt-in, separate from the strict script-setup entry point. Applications
// must explicitly lower any browser markup to their own host vocabulary.
export function compileOptions(source, filename, profile = {}) {
  const {descriptor:d,errors} = parse(source,{filename})
  const fail = message => { throw Error(filename + ' ' + message) }
  if(errors.length) fail(errors[0])
  if(!d.template || d.scriptSetup || d.script?.lang || d.template.lang ||
     d.script?.src || d.template.src || d.customBlocks.length) fail('expected inline JS and template')
  if(d.styles.length) {
    if(!profile.styles) fail('unsupported style')
    profile.styles(d.styles,filename)
  }
  const ast = parseTemplate(d.template.content)
  const tags = new Set(profile.elements || [])
  function visit(n) {
    if(n.type===1){
      const reject = (item, name) => fail('line '+(d.template.loc.start.line+item.loc.start.line-1)+' unsupported '+name)
      if ((n.tagType===0 || ['transition','transition-group','Transition','TransitionGroup'].includes(n.tag))
          && !tags.has(n.tag)) reject(n,n.tag)
      for(const p of n.props){
        if(p.type===7 && profile.inertGuard?.(p)) continue
        if(p.type===7 && (!['on','if','else','else-if','model','for','bind','slot','once',...profile.directives||[]].includes(p.name)
           || p.modifiers.some(m=>!profile.modifiers?.includes(m.content)))) reject(p,p.loc.source)
        if(['innerHTML','outerHTML'].includes(p.arg?.content||p.name)) reject(p,p.loc.source)
      }
    }
    for(const child of n.children||[]) visit(child)
  }
  visit(ast)
  const result = compileTemplate({filename,id:'native',source:d.template.content,
    compilerOptions:{hoistStatic:false,isCustomElement:t=>tags.has(t),
      nodeTransforms: profile.transforms || [], directiveTransforms:profile.directiveTransforms || {}}})
  if(result.errors.length) fail(result.errors[0])
  const script = d.script ? rewriteDefault(d.script.content,'__nativeOptions') : 'const __nativeOptions={}'
  return script+'\n'+result.code+'\n__nativeOptions.render=render\nexport default __nativeOptions'
}

export const optionsSfc = (profile = {}) => ({ name:'native-options',setup(build) {
  build.onLoad({filter:/\.vue$/}, async ({path})=>({
    contents:compileOptions(await readFile(path,'utf8'),path,profile),loader:'js'
  }))
}})

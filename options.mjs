import { parse, compileTemplate, rewriteDefault, babelParse, extractIdentifiers } from '@vue/compiler-sfc'
import { parse as parseTemplate, createInterpolation, transformModel, DOMDirectiveTransforms } from '@vue/compiler-dom'
import { readFile } from 'node:fs/promises'

const contentProperty = name => /^(textContent|innerHTML|outerHTML)$/i.test(name.replaceAll('-',''))

// In a native host there is no browser default action or bubbling.
// Accept those modifiers only if an adapter explicitly requests that policy.
export function nativeProfile({elements=[], attributes={}, ignore=[], nativeEvents=false,
  modifiers=[], styles, legacyForKeys=false, keyEvents=false, renderScript=false, textInputModel=false,
  componentModelModifiers=false, keyEventGuards=false, textContent=false} = {}) {
  const bindings = { show:'shown', ...attributes }
  const directiveTransforms = {}
  for (const [name, key] of Object.entries(bindings)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key) || ['innerHTML','outerHTML'].includes(key) ||
        (textContent && contentProperty(key)))
      throw Error('Unsafe host property '+key)
    directiveTransforms[name] = d => ({props:[{type:16, loc:d.loc,
      key:{ type:4, isStatic:true, content:key, constType:3, loc:d.loc },value:d.exp}]})
  }
  for (const name of ignore) directiveTransforms[name] = () => ({props:[]})
  if (textContent && Object.hasOwn(directiveTransforms,'text'))
    throw Error('Cannot map or ignore v-text with textContent enabled')
  if (textInputModel) {
    directiveTransforms.model = (dir,node,context) => node.tag==='input'
      ? transformModel(dir,node,context) : DOMDirectiveTransforms.model(dir,node,context)
  }
  const keyboard = p => keyEvents && p.arg?.isStatic && ['keydown','keyup'].includes(p.arg.content)
  const keyModifier = m => ['ctrl','shift','meta','alt','exact','enter','esc','escape','up','down',
    'left','right','space','tab','delete'].includes(m.content)
  // With no handler, guarding the browser default action has no native effect.
  const inertGuard = p => nativeEvents && p.name==='on' && !p.exp &&
    p.modifiers.some(m=>m.content==='prevent') &&
    p.modifiers.every(m=>['stop','prevent','self','exact'].includes(m.content) || (keyboard(p) && keyModifier(m)))
  const keyGuard = p => p.name==='on' && p.exp && keyboard(p) &&
    p.modifiers.some(keyModifier) && p.modifiers.every(m=>keyModifier(m) ||
      (nativeEvents && keyEventGuards && ['stop','prevent'].includes(m.content)))
  return {
    elements, styles, directiveTransforms, directives:Object.keys(directiveTransforms), inertGuard,
    legacyForKeys, keyGuard, renderScript, textInputModel, componentModelModifiers, textContent,
    modifiers:[...modifiers,...(nativeEvents ? ['stop','prevent','self'] : [])],
    transforms:[node => {
      if (!nativeEvents || node.type!==1) return
      node.props=node.props.filter(p=>{
        if (p.type!==7 || p.name!=='on' || !p.modifiers.length) return true
        if (keyGuard(p)) {
          // A direct native event has no browser propagation or default action.
          // Keep every real key and modifier condition for Vue's code generator.
          p.modifiers=p.modifiers.filter(keyModifier)
          return true
        }
        if (inertGuard(p)) return false
        if (p.modifiers.some(m=>!['stop','prevent','self'].includes(m.content)))
          throw Error('Unsupported native event '+p.loc.source)
        p.modifiers=[]
        return Boolean(p.exp)
      })
    }]
  }
}

// Bundled import() may lack Symbol.toStringTag. Vue also checks this flag
// before unwrapping the component's default export in defineAsyncComponent.
function moduleMarker(script, scriptOnly = false) {
  if (scriptOnly && !script.includes('export')) return ''
  const simple = !script.includes('__esModule') && !script.includes('\\u')
  if (!scriptOnly && simple) return '\nexport const __esModule=true\n'
  const {program,tokens}=babelParse(script,{sourceType:'module',tokens:true})
  if (scriptOnly && !program.body.some(node => node.type==='ExportDefaultDeclaration' ||
      (node.type==='ExportNamedDeclaration' && node.specifiers.some(s=>
        (s.exported?.name ?? s.exported?.value)==='default')))) return ''
  if (simple) return '\nexport const __esModule=true\n'
  const marker=id=>(id?.name ?? id?.value)==='__esModule'
  for (const node of program.body) {
    if (node.type!=='ExportNamedDeclaration') continue
    const decl=node.declaration
    if (node.specifiers.some(s=>marker(s.exported)) || marker(decl?.id) ||
        decl?.declarations?.some(d=>extractIdentifiers(d.id).some(marker))) return '\n'
  }
  // An existing private binding must keep its original value.
  const names=new Set(tokens.map(t=>t.value))
  let name='__esModule'
  while (names.has(name)) name+='_'
  return '\nconst '+name+'=true\nexport { '+name+' as __esModule }\n'
}

// Opt-in, separate from the strict script-setup entry point. Applications
// must explicitly lower any browser markup to their own host vocabulary.
export function compileOptions(source, filename, profile = {}) {
  const {descriptor:d,errors} = parse(source,{filename})
  const fail = message => { throw Error(filename + ' ' + message) }
  if(errors.length) {
    const line=errors[0].loc?.start.line
    fail(line ? 'line '+line+' '+errors[0] : errors[0])
  }
  if((!d.template && !(d.script && profile.renderScript)) || d.scriptSetup || d.script?.lang || d.template?.lang ||
     d.script?.src || d.template?.src || d.customBlocks.length) fail('expected inline JS and template')
  if(d.styles.length) {
    if(!profile.styles) fail('unsupported style')
    profile.styles(d.styles,filename)
  }
  if(!d.template) return d.script.content+moduleMarker(d.script.content,true)
  const tags = new Set(profile.elements || [])
  const isCustomElement = tag => tags.has(tag)
  const ast = parseTemplate(d.template.content,{isCustomElement,prefixIdentifiers:true})
  let changed = false
  let usesKeys = false
  function normalizeKey(node, reject) {
    if (node.tag!=='template' || !node.props.some(p=>p.type===7 && p.name==='for')) return
    const key = p => (p.type===6 && p.name==='key') ||
      (p.type===7 && p.name==='bind' && p.arg?.isStatic && p.arg.content==='key')
    const children=node.children.filter(c=>c.type!==3)
    if (children.length!==1 || children[0].type!==1) return
    const child=children[0], binding=child.props.find(key)
    if (!binding) return
    if (node.props.some(key) || child.props.some(p=>p.type===7 &&
        ['for','if','else','else-if','slot'].includes(p.name))) reject(binding,'ambiguous key')
    node.props.push(binding)
    child.props.splice(child.props.indexOf(binding),1)
    changed = true
  }
  function normalizeText(node,reject) {
    const text=node.props.find(p=>p.type===7 && p.name==='text')
    if (!text) return
    if (node.tagType!==0 || !tags.has(node.tag) || ['slot','template','component'].includes(node.tag)
        || node.children.length || !text.exp?.content.trim() || text.arg || text.modifiers.length)
      reject(text,text.loc.source)
    for (const p of node.props) {
      if (p===text) continue
      const clash=p.type===6 ? contentProperty(p.name)
        : p.name==='bind' ? !p.arg?.isStatic || contentProperty(p.arg.content)
        : !['on','for','if','else-if','else','once','show'].includes(p.name)
      if (clash) reject(p,'v-text with '+p.loc.source)
    }
    // Let Vue handle lexical scope and display conversion in its normal
    // interpolation transform. No expression is serialized back to markup.
    node.props.splice(node.props.indexOf(text),1)
    node.children.push(createInterpolation(text.exp,text.loc))
    changed = true
  }
  function visit(n) {
    if(n.type===1){
      const reject = (item, name) => fail('line '+(d.template.loc.start.line+item.loc.start.line-1)+' unsupported '+name)
      if(profile.legacyForKeys) normalizeKey(n,reject)
      if(profile.textContent) normalizeText(n,reject)
      if (profile.textInputModel && n.tag==='input' && n.props.some(p=>p.type===7 && p.name==='model')) {
        for (const p of n.props) {
          const clash=p.type===6 ? ['value','modelValue','model-value'].includes(p.name) ||
              (p.name==='type' && p.value?.content!=='text')
            : (p.name==='model' && (p.arg || p.modifiers.length)) ||
              (p.name==='bind' && (!p.arg?.isStatic || ['type','value','modelValue','model-value'].includes(p.arg.content)))
          if (clash) reject(p,'text input '+p.loc.source)
        }
      }
      if ((n.tagType===0 || ['transition','transition-group','Transition','TransitionGroup'].includes(n.tag))
          && !tags.has(n.tag)) reject(n,n.tag)
      for(const p of n.props){
        if(['innerHTML','outerHTML'].includes(p.arg?.content||p.name)) reject(p,p.loc.source)
        if(p.type===7 && profile.keyGuard?.(p)) { usesKeys=true; continue }
        if(p.type===7 && profile.inertGuard?.(p)) continue
        // Keep Vue's generated modelModifiers and runtime emit semantics on components.
        if(profile.componentModelModifiers && n.tagType===1 && p.type===7 && p.name==='model' &&
            p.modifiers.every(m=>m.content==='trim' || m.content==='number')) continue
        if(p.type===7 && (!['on','if','else','else-if','model','for','bind','slot','once',...profile.directives||[]].includes(p.name)
           || p.modifiers.some(m=>!profile.modifiers?.includes(m.content)))) reject(p,p.loc.source)
      }
    }
    for(const child of n.children||[]) visit(child)
  }
  visit(ast)
  const result = compileTemplate({filename,id:'native',source:d.template.content,
    ast:changed?ast:undefined,
    compilerOptions:{hoistStatic:false,isCustomElement,
      runtimeModuleName:usesKeys?'vue-nona-compat/keys':'vue',
      nodeTransforms: profile.transforms || [], directiveTransforms:profile.directiveTransforms || {}}})
  if(result.errors.length) fail(result.errors[0])
  const script = d.script ? rewriteDefault(d.script.content,'__nativeOptions') : 'const __nativeOptions={}'
  return script+'\n'+result.code+'\n__nativeOptions.render=render'+moduleMarker(script)+'export default __nativeOptions'
}

export const optionsSfc = (profile = {}) => ({ name:'native-options',setup(build) {
  build.onLoad({filter:/\.vue$/}, async ({path})=>({
    contents:compileOptions(await readFile(path,'utf8'),path,profile),loader:'js'
  }))
}})

import { h, ref, nextTick } from 'vue'
import { createTreeApp } from 'vue-nona-compat/tree-app'
import { installQueries } from 'vue-nona-compat/adapter'

const text = ref('a'), calls = []
const app = createTreeApp({
  data:() => ({value:'', slow:null}),
  apollo:{
    value:{
      query:'read', debounce:100, variables:()=>({term:text.value}),
      result() {
        if (this.value !== 'новый' || calls.length !== 1 || calls[0] !== this.value) {
          throw Error('Expected one result for the final input')
        }
        nextTick(() => {
          if (this.$apollo.queries.value.loading) throw Error('Still loading')
          this.$apollo.addSmartQuery('slow',{query:'read', debounce:30000, variables:()=>({term:'cancel'})})
          if (!this.$apollo.queries.slow.loading) throw Error('Expected a queued request')
          app.unmount()
          if (this.$apollo.queries.slow || calls.length !== 1) throw Error('Pending request survived disposal')
          console.log('PASS one debounced request and timer disposal')
        })
      }
    }
  },
  render() { return h('text',null,this.value) }
},{configure(a){
  a.use(installQueries,{
    query({variables}) {
      calls.push(variables.term)
      return Promise.resolve({data:{value:variables.term}})
    }
  })
}})
app.mount()
if (calls.length) throw Error('Immediate request')
text.value = 'но'
nextTick(() => { text.value = 'новый' })

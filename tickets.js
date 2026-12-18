import { ref, computed, watch } from 'vue'

export function useTickets() {
  const size = process.env?.NONA_DESK_RECORDS === '1000' ? 1000 : 250
  const items = ref(Array.from({ length: size }, (_, i) => ({
    id: i + 1, title: (i % 2 ? 'Печать ' : 'Доступ ') + (i + 1),
    closed: i % 2 === 1, urgent: i % 3 === 0
  })))
  let nextId = size + 1
  const query = ref('')
  const onlyOpen = ref(false)
  const reverse = ref(false)
  const page = ref(1)
  const draft = ref(null)
  const history = ref([])
  const error = ref('')
  const matches = computed(() => {
    const needle = query.value.trim().toLowerCase()
    const result = items.value.filter(t =>
      (!onlyOpen.value || !t.closed) && t.title.toLowerCase().includes(needle))
    return reverse.value ? result.reverse() : result
  })
  const pages = computed(() => Math.max(1, Math.ceil(matches.value.length / 5)))
  const rows = computed(() => matches.value.slice(page.value * 5 - 5, page.value * 5))
  watch([query, onlyOpen, reverse], () => { page.value = 1 })
  watch(pages, size => { page.value = Math.min(page.value, size) })
  watch(() => draft.value?.title, title => {
    if (title?.trim()) error.value = ''
  })

  function edit(item) {
    error.value = ''
    draft.value = item ? { ...item } : { id: 0, title: '', closed: false, urgent: false }
  }
  function updateDraft(change) {
    if (!draft.value) return
    if (typeof change === 'string') draft.value[change] = !draft.value[change]
    else draft.value.title = change.title
  }
  function save() {
    if (!draft.value) return
    const ticket = { ...draft.value, title: draft.value.title.trim() }
    if (!ticket.title) {
      error.value = 'Введите название'
      return
    }
    const before = items.value.find(t => t.id === ticket.id)
    if (!before) ticket.id = nextId++
    history.value.push({ id: ticket.id, before })
    items.value = before
      ? items.value.map(t => t.id === ticket.id ? ticket : t)
      : [...items.value, ticket]
    draft.value = null
  }
  function undo() {
    const change = history.value.pop()
    if (!change) return
    items.value = change.before
      ? items.value.map(t => t.id === change.id ? change.before : t)
      : items.value.filter(t => t.id !== change.id)
  }
  return { query, onlyOpen, reverse, page, pages, rows, matches, draft, history, error, edit, updateDraft, save, undo }
}

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createTestGui } from './test-gui.mjs'

const { gui, all, close } = createTestGui()
runInNewContext(readFileSync('out/desk.js','utf8'), {
  console, process: { getBuiltinModule: () => gui }
})
const texts = () => all('text').map(el => el.props.text)
const values = () => all('entry').map(el => el.props.text)
const settle = () => new Promise(resolve => setImmediate(resolve))
async function click(label) {
  const button = all('button').find(b => b.props.text === label)
  assert.ok(button?.props.enabled, label)
  button.events.activate()
  await settle()
}
async function fill(index, text) {
  const entry = all('entry')[index]
  entry.props.text = text
  entry.events.input({ text })
  await settle()
}

const controls = () => [...all('button'), ...all('entry')]
const released = n => Object.keys(n.events).length === 0
const see = expected => assert.ok(texts().includes(expected), expected + ' missing in ' + texts())
const records = () => texts().filter(s => /^#\d+ · /.test(s))
see('Заявок: 250 · 1/50')
assert.equal(new Set(records()).size, 5)
await click('Далее')
see('Заявок: 250 · 2/50')
await fill(0, ' ПЕЧАТЬ 250 ')
see('Заявок: 1 · 1/1')
see('#250 · Печать 250 · Закрыта · Срочный')
await fill(0, 'нет совпадений')
see('Ничего не найдено')
await fill(0, '')
await Promise.all([fill(0, 'Доступ'), fill(0, 'Печать 250')])
see('Заявок: 1 · 1/1')
await fill(0, '')
await click('Открытые')
see('Заявок: 125 · 1/25')
assert.deepEqual(records().map(r => r.split(' ')[0]), ['#1','#3','#5','#7','#9'])
for (let i = 1; i < 25; i++) await click('Далее')
see('Заявок: 125 · 25/25')
await click('Все')
await click('№1')
await fill(1, 'Черновик')
await click('Порядок')
assert.deepEqual(records().map(r => r.split(' ')[0]), ['#250','#249','#248','#247','#246'])
assert.equal(values()[1], 'Черновик')
see('Редактор №1')
await click('Отмена')
assert.equal(values().length, 1)
await click('Порядок')
see('#1 · Доступ 1 · Открыта · Срочный')
await click('№1')
await fill(1, '   ')
await click('Сохранить')
see('Введите название')
await Promise.all([fill(1, 'Печать 2'), click('Статус')])
assert.equal(values()[1], 'Печать 2')
assert.ok(!texts().includes('Введите название'), 'editing must clear stale validation')
await Promise.all([click('Приоритет'), click('Приоритет'), click('Приоритет')])
await click('Сохранить')
see('#1 · Печать 2 · Закрыта · Обычный')
await fill(0, 'Печать 2')
assert.ok(records().some(s => s.startsWith('#2 · ')))
assert.ok(records().some(s => s.startsWith('#1 · ')))
await fill(0, '')
await click('Вернуть')
see('#1 · Доступ 1 · Открыта · Срочный')
await click('Создать')
await fill(1, 'Проверка связи')
await Promise.all([click('Сохранить'), click('Сохранить')])
see('Заявок: 251 · 1/51')
see('История: №251')
await fill(0, 'связи')
see('#251 · Проверка связи · Открыта · Обычный')
await click('Вернуть')
see('Ничего не найдено')
await fill(0, '')
const baseline = controls().length
for (let i = 0; i < 100; i++) {
  const before = controls()
  await click('№1')
  const editor = controls().filter(n => !before.includes(n))
  assert.ok(editor.length >= 5)
  await click('Отмена')
  assert.ok(editor.every(released))
  assert.equal(controls().length, baseline)
}
see('Заявок: 250 · 1/50')
await click('№1')
const pending = fill(1, 'closing')
close()
await pending
console.log('PASS desk: 250 records, filters, paging, validation, sorting, save, undo, 100 editor cycles')

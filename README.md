# vue-nona-compat

Эксперимент с [Nona v0.38.0](https://github.com/40oleg/nona/tree/v0.38.0)
и Vue 3.5.22. [Контракт](SPEC.md) описывает конечную цель.
[Результаты и ограничения](REPORT.md).

## Постраничный список

```vue
<script setup>
import { ref } from 'vue'
import { NPagedList, NButton } from 'vue-nona-compat'
const rows = Array.from({ length: 501 }, (_, i) => ({ id: i, name: 'Позиция ' + (i + 1) }))
const selected = ref(null)
</script>
<template>
  <NPagedList :items="rows" :page-size="8" :height="440"
    previous-label="Ранее" next-label="Ещё" empty-label="Нет записей">
    <template #default="{ item, index }">
      <NButton :key="item.id" @click="selected = item.id">{{ index + 1 }} · {{ item.name }}</NButton>
    </template>
  </NPagedList>
</template>
```

Прокрутка сама по себе сохраняет все кнопки и поля в нативной сцене.
`NPagedList` вызывает слот только для текущей страницы, передавая строку и её
индекс во всём массиве. По умолчанию на странице восемь записей, расстояние
между ними равно двум логическим пикселям. Новую выборку с первой страницы
можно открыть через смену `:key` на самом списке. При сокращении массива
компонент ограничивает номер страницы последней доступной.

В [Nona v0.38.0](https://github.com/nona-friends/nona/blob/v0.38.0/docs/gui.md)
на окно доступно 128 активных элементов управления. При выборе размера страницы
учитывайте остальные кнопки и поля окна и две кнопки перелистывания. Состояние
редактируемых строк храните в родительской модели по идентификатору. При уходе
со страницы её виджеты освобождаются. Команда `node paged-list.test.mjs` проверяет
переходы и число подписок на тестовом адаптере.

## Многострочный ввод

```vue
<script setup>
import { ref } from 'vue'
import { NTextView } from 'vue-nona-compat'
const notes = ref('Первая строка\nВторая строка')
</script>
<template>
  <NTextView v-model="notes" accessible-name="Заметки" :height="240" :wrap="false" />
</template>
```

Компонент использует [textview Ноны](https://github.com/nona-friends/nona/blob/v0.38.0/docs/gui-elements.md#multiline-textview).
Enter вставляет перевод строки. По умолчанию доступны редактирование и перенос по словам.
С `:editable="false"` остаются выделение и копирование. Ширина занимает доступное место,
высота по умолчанию равна 120 логическим пикселям. Допустим корректный Unicode без NUL,
до 65 535 кодовых единиц UTF-16. Обработчик `update:modelValue` получает весь текст.
Подтверждённый пользовательский ввод и изменение размеров сохраняют буфер. Замена
значения из кода сбрасывает выделение и курсор, событие ввода при этом не возникает.
Проверка `node textview.test.mjs` собирает SFC и проверяет патчи на тестовом адаптере.

## Экспериментальная поддержка Options API

При программной сборке можно включить обычный JavaScript-блок
`<script>export default { ... }</script>` с шаблоном, именованные слоты,
локальную регистрацию компонентов и шаблоны без скрипта.

```js
import { buildApplication } from 'vue-nona-compat/build'
await buildApplication('entry.js', 'out/app.js', {
  options: {},
  alias: { '~': absoluteSourceDirectory },
  plugins: []
})
```

Опция `options` включает Options API в единственном Vue Runtime и выбирает
компилятор обычных SFC для всей сборки. При её отсутствии сохраняется
исходная проверка script setup. В одном профиле эти два формата пока
не смешиваются. Обработчики esbuild и алиасы задаёт разработчик.
Встроенный профиль не реализует браузерные теги, DOM или CSS.
Если подключить свои `elements`, `transforms`, `directives`,
`directiveTransforms`, `modifiers` и `styles`, их поведение и проверку
должен обеспечивать адаптер приложения. Применяйте только доверенные
скрипты и шаблоны.

`createTreeApp(component, {rootProps, configure, commit, dispose})` из
`vue-nona-compat/tree-app` передаёт в configure экземпляр приложения Vue
до монтирования, в commit — корень логического дерева после обновлений.
Метод `applied()` ждёт публикации дерева. За подтверждение отрисовки
в окне отвечает его адаптер. Вызов `unmount()` освобождает компоненты.
Для проверки выполните `node options.test.mjs`.

### Переключение страниц через KeepAlive

Компонент `KeepAlive` из `vue` сохраняет состояние Vue при смене страницы.
Поместите в него один активный компонент и дайте ему стабильный ключ.

```js
import { h, KeepAlive, ref } from 'vue'

// pages maps route names to components registered by the application.
export function createWorkspace(pages) {
  const active = ref(Object.keys(pages)[0])
  return {
    open(name) {
      if (!Object.hasOwn(pages, name)) throw Error('Unknown page ' + name)
      active.value = name
    },
    view: {
      render() {
        return h(KeepAlive, { max: 6 }, () => h(pages[active.value], { key: active.value }))
      }
    }
  }
}
```

При уходе со страницы рендерер снимает нативные подписки и освобождает
её виджеты. При возврате он заново создаёт их из состояния Vue.
Храните черновики в модели. Фокус, прокрутка, позиция курсора и выделение
скрытой страницы автоматически не восстанавливаются. Для приостановки
фоновой работы используйте `onDeactivated` и `onActivated` в компонентах
внешнего приложения. Отдельное дерево внутри `projectComponent` живёт
до размонтирования родителя. Проверка запускается через `node retained.test.mjs`.

### Адаптация существующего интерфейса

Модуль `vue-nona-compat/adapter` связывает компоненты, которые рассчитаны
на другую библиотеку виджетов, с нативной сценой. Пример точки входа
для профиля Options API с парой именованных слотов и кнопкой

```js
import { h } from 'vue'
import { createApp } from 'vue-nona-compat'
import { hostComponent, projectComponent, visibleNodes, readText } from 'vue-nona-compat/adapter'
import Page from './Page.vue'

const view = projectComponent(Page, {
  configure(app) {
    app.component('Action', hostComponent('action', ['title', 'hint']))
  },
  render(root) {
    const actions = visibleNodes(root).filter(n => n.type === 'action')
    return h('column', {}, actions.map(n =>
      h('button', { key: n.props.id, onClick: n.props.onClick }, readText(n))))
  }
})
createApp(view, { width: 640, height: 480 }).mount()
```

`hostComponent` сохраняет атрибуты, обработчики и слоты. Для слотов с параметрами
передайте третьим аргументом функцию `(name, attrs) => props`. Например,
`hostComponent('field', ['label'], (name, attrs) => name === 'label' ? { value: attrs.value } : { submit: attrs.onSubmit })`.
Функция вызывается при рендере только для переданных слотов, включая `default`.
Без неё слоты вызываются без аргументов.
Именованные слоты идут в указанном порядке перед default. `visibleNodes`
пропускает комментарии и поддеревья с ложным `shown`. `readText` объединяет
текст видимых узлов. `projectComponent` монтирует отдельное логическое
дерево в том же экземпляре runtime и размонтирует его с окном. Функция
`onCommit(instance, root)` сообщает об изменении логического дерева.
Для измерений нативной сцены используйте `onScene` в параметрах окна.

Обе функции, `projectComponent` и `createTreeApp`, принимают необязательный
параметр `rootProps`. Vue получает этот объект при создании приложения.
Например, `rootProps: {title: 'Выбор', limit: 0, onSelect: selectItem}`
задаёт начальные props и обработчик события `select` корневого компонента.
Замена объекта после запуска не обновляет корневые props. Для меняющихся
данных используйте реактивное состояние или компонент-обёртку.

Настройте сборку в отдельном файле

```js
import { buildApplication } from 'vue-nona-compat/build'
import { nativeProfile } from 'vue-nona-compat/options'
import { queryDocuments } from 'vue-nona-compat/documents'

await buildApplication('entry.js', 'out/app.js', {
  options: nativeProfile({
    elements: ['section', 'span'],
    attributes: { note: 'plainNote' },
    ignore: ['tooltip'],
    nativeEvents: true
  }),
  plugins: [queryDocuments()]
})
```

`nativeProfile` преобразует `v-show` в `shown`, а перечисленные в
`attributes` директивы в свойства. Ответственность за их отображение
лежит на функции render. В Options API поддерживается `v-once`.
Параметр `nativeEvents` разрешает удалять
`.stop`, `.prevent` и `.self` только для сред без всплытия и браузерных действий
по умолчанию. Запись `@click.exact.prevent` без обработчика в таком профиле
пропускается. С обработчиком `.exact` отклоняется, поскольку требуется
проверка клавиш-модификаторов у указателя. В `ignore` перечисляйте только ненужные директивы.
Стили требуют собственного обработчика. HTML нигде не интерпретируется.

Профиль `nativeProfile({ elements:['input'], textInputModel:true })`
компилирует `<input type="text" v-model="term">` как логический узел
со свойствами `modelValue` и `onUpdate:modelValue`. Проектор сопоставляет
узел с полем ввода и передаёт новое значение. Отдельный `@input` вызывайте
только для пользовательского изменения. Тип можно опустить. Другие типы,
динамический тип, явный value, привязки объектом и модификаторы модели
в таком поле отклоняются.

Для доверенных компонентов с написанной вручную render-функцией можно
включить `nativeProfile({ renderScript: true })`. Компилятор передаёт
сборщику содержимое встроенного `<script>` без шаблона. JavaScript
выполняется как есть, проверка тегов шаблона на него не распространяется.
Для старой формы `functional: true` с `render(h, { props })` оберните
параметры компонента в `functionalRender(options)` из
`vue-nona-compat/adapter`. Поддержаны `attrs`, `props`, `class`, `key`
и обычные дочерние узлы. Другие поля данных VNode вызывают ошибку.

Если отдельный дочерний компонент принимает `value` и отправляет
`input` с новым значением, зарегистрируйте `valueModel(Child)` из
`vue-nona-compat/adapter` в его родителе. Обёртка связывает этот контракт
со стандартным `v-model` Vue 3, передаёт слоты и сохраняет обработчик
`@input`. Новое значение от родителя само по себе событие не создаёт.
Объект браузерного события обёртка не разбирает.

`hostTable({rowKey: item => item.id})` из `vue-nona-compat/adapter`
строит логические узлы `host-table`, `host-row` и `host-cell` из свойств
`items` и `fields`. Поле задаётся строкой или объектом с ключом `key`.
Слот `cell(name)` или общий слот `cell()` получает `item`, `field`, `index`
и `value`. Для поля без слота используется текст значения. Назначьте
каждой строке уникальный стабильный ключ. После перестановки сохраняется
узел строки и обновляется индекс в обработчике. Геометрию, управление
страницами и заголовки определяет нативное представление.

При наличии обработчика `@sort-changed` узел `host-table` предоставляет
`sortBy`, `sortDesc` и `onSort(key)`. Вызов для поля с `sortable:true`
передаёт в обработчик объект `{ sortBy, sortDesc }`. Первый выбор задаёт
возрастание, повторный меняет направление. Владелец таблицы обновляет
параметры и сам запрашивает или сортирует строки.

Для объектов с дополнительными сведениями задайте слот `row-details`.
Он создаёт `host-details` после ячеек раскрытой строки. Ячейки и этот
слот получают `toggleDetails` и `detailsShowing`. Состояние привязано
к объекту строки, сохраняется при перестановке и не меняет входные
данные. При замене объекта оно заново читается из `_showDetails`.

Для старых шаблонов есть параметр `nativeProfile({ legacyForKeys: true })`.
Он переносит `:key` с единственного дочернего элемента на `<template v-for>`
в синтаксическом дереве Vue. Условия и вложенные циклы на этом элементе
не поддерживаются. При нескольких дочерних элементах действуют обычные
проверки компилятора. По умолчанию перенос отключён.

### Сочетания клавиш в проекции

Профиль `nativeProfile({ nativeEvents:true, keyEvents:true })` компилирует
обработчики `@keydown` и `@keyup` с фильтрами `ctrl`, `shift`, `alt`, `meta`,
`exact`, `enter`, `esc`, `space`, `tab`, `delete` и стрелками. Для передачи
события в проекцию адаптер вызывает `dispatchKey` из `vue-nona-compat/keys`.

```js
app.addShortcut(0xff0d, 4, () => {
  const editor = activeEditor()
  if (editor) dispatchKey(editor.props, 'keydown', { key:'Enter', ctrlKey:true })
})
```

Здесь `activeEditor()` находит адресата на активной странице приложения.
Каждую комбинацию нативное приложение регистрирует отдельно. Автоматического
перехвата клавиатуры и имитации браузерного всплытия нет. При `.exact`
дополнительный модификатор блокирует обработчик. Встроенные фильтры
клавиш работают с именами `Enter`, `Escape`, `ArrowUp` и аналогичными значениями.

Необязательный плагин `queryDocuments()` собирает доверенные файлы
`.graphql` с именованной операцией или фрагментом и строками
`#import "./fragment.graphql"` в объекты `{ name, source }`.
Ожидаются один документ на файл и ациклические импорты без повторов.
Валидация схемы, выполнение запросов и кэш остаются за приложением.

Для нескольких компонентов с общим транспортом установите плагин
в `configure` до монтирования дерева с включённым Options API.

```js
import { installQueries } from 'vue-nona-compat/adapter'

function configure(app) {
  app.use(installQueries, {
    async query({ query, variables }) {
      return { data: { row: await loadRow(query, variables.id) } }
    }
  })
}
```

Определите `loadRow` в приложении. У каждого компонента свои обработчики
`this.$apollo.queries`, даже когда имена полей совпадают. Плагин объединяет
поля `apollo` из mixin и компонента, запускает привязки в `created` и снимает
их в `beforeUnmount`. `this.$apollo.queries.row.refetch()` обновляет конкретное
поле. Передайте `refetch({ after: cursor })`, чтобы изменить часть переменных
запроса. Остальные значения сохраняются до следующего изменения реактивных
параметров. Значение `null` передаётся явно. Для смены направления выборки
сбросьте прежние аргументы, например через
`refetch({ before: cursor, last: 10, first: null, after: null })`.

Вызов `this.$apollo.queries.row.subscribeToMore(spec)` добавляет подписку
во время работы, в том числе из обработчика `result`. Формат `spec`
совпадает с форматом декларативной подписки ниже. Зарегистрируйте её один
раз, так как `result` может срабатывать при каждом обновлении. Возвращённая
функция отключает подписку. Она также снимается при размонтировании.

Когда в подписке нет `updateQuery`, транспорт может предоставить
синхронную функцию `mergeSubscription(previous, info)`. Она получает
результат до преобразования и объект с полями `query`, `queryVariables`,
`subscription`, `variables` и `subscriptionData`. Верните новый объект
данных для публикации или прежний объект либо `undefined` для пропуска.
Обработчик `updateQuery` имеет приоритет. Правила объединения записей
и хранения данных определяет приложение.

Прямой вызов `this.$apollo.query(args)` делегирует обработку транспорту,
поэтому результат и отмену такого вызова контролирует приложение. Плагин
реализует только перечисленные операции. Используйте один способ привязки
на компонент.

Для ручного управления вызовите в created
`this.release = bindQueries(this, client, this.$options.apollo)`
и в beforeUnmount вызовите `this.release()`. Функция экспортируется из
`vue-nona-compat/adapter`. Предоставьте свой клиент на экземпляр компонента
с методом `query({query, variables})`, возвращающим Promise с `{data}`.
При наличии параметров `errorPolicy`, `fetchPolicy` или `context` адаптер
добавляет их к аргументам запроса. Значения можно задать функциями компонента.
Изменение реактивных параметров повторяет запрос. Обработку частичных ошибок
и кеширование выполняет транспорт. Обработчик `result` получает ответ целиком,
в том числе `errors`, если транспорт вернул их вместе с данными.
В конфигурации по имени поля доступны query, variables, skip, update,
manual, result, error и watchLoading. Реактивные параметры перезапускают
запрос, запоздалые результаты отбрасываются. В `client.queries[key]`
доступны loading и refetch. Отмена сетевого транспорта, политики fetch
и полная совместимость с Apollo не реализованы.

Если транспорт предоставляет `mutate` или `subscribe`, одноимённые методы
`this.$apollo` делегируют ему прямые вызовы. Прямую подписку закрывает
приложение. Для автоматической очистки задайте `apollo.$subscribe` как
словарь с полями `query`, `variables`, `context`, `skip`, `result`, `error`
или добавьте к конкретному запросу `subscribeToMore` (объект либо массив).

```js
const apollo = {
  count: {
    query: 'totals',
    subscribeToMore: {
      document: 'changes',
      variables() { return { id: this.id } },
      updateQuery(previous, { subscriptionData }) {
        return { ...previous, count: previous.count + subscriptionData.data.delta }
      }
    }
  }
}
```

Транспорт возвращает из `subscribe({query, variables, context})` объект
с методом `subscribe({next, error})`, тот возвращает функцию очистки или
объект с `unsubscribe()`. Привязка к запросу запускается после ответа.
`updateQuery` получает исходные данные до `update`. Верните новый объект
для обновления поля, прежнюю ссылку или `undefined` для пропуска.
Ошибки потока обрабатывает `onError` или `error`. Адаптер освобождает
подписки при смене параметров, пропуске и размонтировании. Повторный
запрос временно отключает связанный поток. Восстановление пропущенных
событий и объединение записей по идентификатору остаются за транспортом.

Проверки запускаются командами `node adapter.test.mjs`, `node subscriptions.test.mjs`,
`node documents.test.mjs` и `node options.test.mjs`.

## Диспетчер заявок

### Подключение из своего проекта

Из checkout этой версии выполните `npm ci`, затем `npm pack`.
Скопируйте полученный архив `vue-nona-compat-0.2.0.tgz` в новый проект.
В новом каталоге выполните:

```sh
npm init -y
npm install ./vue-nona-compat-0.2.0.tgz
npx --no-install vue-nona-build entry.js bundle.js
# Ubuntu 24.04 x64 with GTK installed:
npx --no-install vue-nona-build entry.js app --elf
./app
```

В `entry.js` импортируйте `createApp` из `vue-nona-compat`, а SFC —
из своего файла. Импорты реактивности из `vue` разрешаются сборщиком
в закреплённый runtime-core. Сохраните созданный package-lock.json;
последующая установка возможна через `npm ci --offline` после заполнения
кэша. ELF-сборка проверяет SHA-256 SDK Nona v0.38.0.

Команда `npm run test:consumer` тестирует установку локального архива
в отдельный проект, офлайн-переустановку по lock-файлу и пересборку SFC.

Команда `bash ci/build-external-desk.sh` собирает весь диспетчер в отдельном
проекте из архива текущей версии и сохраняет ELF в `out/native`.
Для проверки только JavaScript-сборки передайте аргумент `bundle`.
Lock-файл внешнего проекта сохраняется в `out/receipts/consumer-lock.json`.

В корне проекта выполните `npm ci`, затем `npm test` для проверки
скомпилированного приложения с тестовыми Window и Element. Для запуска
в графическом сеансе Ubuntu с зависимостями из следующего раздела
выполните `npm run desk` и `./out/native`.

В списке 250 вымышленных заявок. Найдите «Печать 250», очистите поиск,
откройте заявку по номеру, измените заголовок и порядок сортировки.
Черновик останется у выбранной заявки. «Отмена» закрывает его без записи,
«Вернуть» отменяет последнее сохранение. Данные хранятся в памяти до выхода.
Пример использует SFC, composable, provide/inject, watch, computed,
слот редактора, события и v-model. Нативный сценарий CI проверяет поиск,
очистку, фильтр и закрытие. Он не покрывает весь редактор.

## Нативное демо

На Ubuntu 24.04 x86-64 с графическим сеансом, Node 22.22.3 и npm
установите системные зависимости и соберите приложение из корня репозитория.

```sh
sudo apt-get install curl file libgtk-4-1 fonts-dejavu-core
npm ci
npm run demo
./out/native
```

Для отдельного счётчика выполните `npm run counter`, затем `./out/native`.
Каждая команда сборки заменяет out/native. Меняйте текст в App.vue или
ServiceRow.vue и повторяйте npm run demo. Переносить на целевую машину
нужно только исполняемый файл. Для скачанного артефакта CI восстановите
право на запуск командой `chmod +x native`, затем выполните `./native`.

Для повторения автоматической приёмки после сборки demo выполните

```sh
docker run --rm -v "$PWD/out/native:/native:ro" -v "$PWD/desktop.sh:/desktop.sh:ro" ubuntu:24.04 bash /desktop.sh demo
```

Для сборки counter последний аргумент замените на counter. Контейнер нужен
только для изоляции приёмки. Само приложение не запускает системных команд.

## Как работает пакет

В `demo.js` создаётся окно. Используйте `createApp(App, options)` из
`vue-nona-compat`, затем `app.mount()`. Приложение владеет окном.
Вызов `await app.applied()` ждёт Vue и завершения вызовов Element для
текущей очереди. Он не подтверждает физическую отрисовку кадра.
Закрытие окна вызывает `app.unmount()`. Таймеры стороннего кода следует
снимать в onUnmounted.

Сборщик перенаправляет `vue` на @vue/runtime-core, а имя пакета на index.js.
Эти настройки обязательны и для другого сборщика. sfc.mjs компилирует
шаблон вместе с script setup. Входящие компоненты импортируйте явно
в PascalCase. tree.js задаёт операции над логическим деревом, scene.js
сравнивает его с сохранёнными Element, components.js реализует компоненты.
Перестановка keyed-узлов внутри одного контейнера сохраняет экземпляры
нативных виджетов. Перенос существующего виджета между разными контейнерами
не входит в поддержанный сценарий этой версии. Операции Element выполняются
за один проход после Vue flush, но Nona v0.38.0 применяет отдельные операции;
единой атомарной транзакции всей сцены пока нет.
Используйте `Ctrl+R` в диспетчере для сортировки с сохранением фокуса
и выделения в поле поиска.
Руководства [Window](https://github.com/40oleg/nona/blob/v0.38.0/docs/gui.md)
и [Element](https://github.com/40oleg/nona/blob/v0.38.0/docs/gui-elements.md)
относятся к используемой версии.

## Воспроизведение первого рубежа

На Ubuntu 24.04 x86-64 нужны Node 22.22.3 с npm для сборки, bash,
curl, tar, file и coreutils. Из корня чистого checkout выполните

```sh
npm ci
npm test
npm run elf
```

Команда npm test собирает out/probe.js, запускает контроль под Node,
затем проверяет скомпилированное демо на тестовом адаптере.
Сборщик esbuild 0.25.10 выбирает production ESM, отключает Options API,
проверяет состав входов и собирает один IIFE без внешних импортов.
Версии runtime-core и compiler-sfc закреплены в package.json и lock-файле.
Компилятор SFC на этом этапе не участвует.

elf.sh загружает официальный архив Linux x64 с проверкой SHA-256,
печатает версию и компилирует тот же JS. После проверки формата ELF
скрипт запускает ./out/native и требует код 0 и строку
`PASS 2/4 unmounted=1`. Для повторного запуска уже собранного файла
достаточно `./out/native`. Если сборка завершилась ошибкой, не используйте
файл от предыдущего запуска.

Проверяется текст узла до и после nextTick, сохранение объекта кнопки,
отсутствие раннего размонтирования, единственный вызов onUnmounted и
удаление кнопки из корня. Маркеры runtime, mount и scheduled отделяют
инициализацию библиотеки, вход в адаптер и ожидание очереди обновлений.

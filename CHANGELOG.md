# v0.4.0 — Native lists, tables and safe actions

- Use `pageSlice` for custom pagination and grouped list options with named model bindings. Tables can format fields and show loading and empty states through slots.
- Share an application cache and call `getClient().refetchQueries(...)` through the query adapter. Pausing and restarting a query discards late results from an earlier request.
- Keep handlers scoped to the current render. Use `guard.once()` to let only one action in a group run, including during a second click before the next render.
- Use `snapshot` in `projectComponent` to capture the state of a committed logical tree for the corresponding view. Enable `textContent` in the native Options API profile to compile `v-text` as literal text.
- Test window shortcuts by key and modifiers through `vue-nona-compat/testing`. The installed archive is checked separately from the source checkout.

The target is Vue 3.5.22 on Nona v0.38.0, Ubuntu 24.04 x86-64 and GTK 4.14+. The application supplies data access. The GitHub release provides the package archive, two Linux executables, evidence, system requirements and SHA-256 checksums.

# v0.3.0 — Retained pages, native controls and query lifetimes

- Keep page state across navigation with Vue KeepAlive. Use `useActivationScope` to discard stale results after a page switch or a change to the selected item, even when the selection returns to its original value.
- Render bounded pages of rows with `NPagedList` and edit multiline text with `NTextView`. Map tabs, listboxes and tables through the opt-in adapter. The table supports local sorting and pagination.
- Use the native compiler profile for model bindings, scoped slots and keyboard events including Escape. Unsupported bindings fail at build time.
- Debounce reactive queries, reuse cached data and detach listeners on teardown. The application still supplies its own transport.
- Exercise a bundled app in a separate Node test project via `vue-nona-compat/testing`. The test GUI checks logical controls and subscriptions. Native input, focus and window behavior still require GTK acceptance.

The GitHub release includes an installable package archive, two Linux executables and their test evidence. The target remains Vue 3.5.22 with Nona v0.38.0 on Ubuntu 24.04 x86-64 and GTK 4.14+. Browser DOM and general CSS are outside this preview.

# v0.2.0 — Options API and native view adapters

- Build ordinary JavaScript Options API components with an explicit native profile. The existing script setup compiler remains the default.
- Project a logical Vue tree into native controls with named slots, visibility, event handlers and configurable text and layout properties.
- Load named GraphQL documents and imported fragments at build time. Bind reactive query variables to an application-supplied client, ignore late results and release watchers on teardown.
- Test the installed adapter and the existing script setup application independently, including native clicks on Linux.

This preview retains Vue 3.5.22 and Nona v0.38.0. It targets Ubuntu 24.04 x86-64 with GTK 4.14+. Applications supply their own widget mappings and data transport. Browser DOM, general CSS and a full GraphQL client remain outside the package.

# v0.1.0 — Native ticket workspace preview

- Vue 3 SFC compilation, script setup, a retained renderer, controlled inputs, nested slots and reactive components.
- Fictional ticket workspace with search, pagination, sort, status filters, editor, validation, create, cancel and undo.
- Local package archive and external consumer build workflow, with pinned framework and compiler tooling.
- Hosted Linux x86-64 native input and responsiveness scenarios at 250 and 1,000 records. The accompanying manifest and test report identify the exact release commit and native receipts.

This preview targets Ubuntu 24.04 with GTK 4.14+. See SYSTEM-REQUIREMENTS.md and the compatibility report for the supported boundary.

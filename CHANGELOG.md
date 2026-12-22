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

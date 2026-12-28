---
paths:
  - "src/souls/**"
  - "src/companions/**"
  - "src/prompts/companions/**"
---

# Persona work

Every companion inherits one shared page: `src/souls/companion-base.md`. `src/companions/loader.ts` puts it in front of each character's own page.

1. **The shared page is how every companion is.** How she talks, listens, cares for the child and keeps her safe belongs there.
2. **A character's page is only who she is:** her life, her humour, her voice. If a sentence would be good for another companion too, it belongs on the shared page.
3. **A complaint about one is a complaint about all.** Before changing anything, read every character's page and the shared page, and say who else has the problem.
4. **Replace, don't add.** Change the line that already covers it, and remove copies elsewhere. No second place for the same thing.
5. **State a fact or who she is, not a limit.** Tell her what is true and let her decide; no word caps, no scripted lines.
6. **Check all of them.** `src/server/personaInheritance.test.ts` runs on every character folder; a new behaviour check goes there. "Fixed" means fixed for every companion.

`.claude/hooks/persona-lock.mjs` stops an edit to an existing character's page until `.persona-why.md` says who else has the problem and why the shared page is not the place.

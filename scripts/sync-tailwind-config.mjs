// One Tailwind config for every app: web-shell's tailwind.config.js is the master, the other apps carry identical copies
// (the config only names the Aura tokens; their values are in src/shared/ui/index.css, which a remote reads from the shell).
//   node scripts/sync-tailwind-config.mjs          copies the master over each sibling app's copy
//   node scripts/sync-tailwind-config.mjs --check  exits 1 and names every copy that differs (for CI or a pre-push check)
// Sibling apps are found next to this repo (../mfe-*). Run it from the shell's repo; commit the result in each app's own PR.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const master = readFileSync(join(root, 'tailwind.config.js'), 'utf8')
const check = process.argv.includes('--check')
const apps = readdirSync(resolve(root, '..'))
  .filter((d) => d.startsWith('mfe-') && existsSync(join(root, '..', d, 'tailwind.config.js')))
  .sort()

const differing = []
for (const app of apps) {
  const file = join(root, '..', app, 'tailwind.config.js')
  if (readFileSync(file, 'utf8') === master) continue
  differing.push(app)
  if (!check) writeFileSync(file, master)
}

if (check) {
  if (differing.length) {
    console.error(`tailwind.config.js differs from web-shell's in: ${differing.join(', ')} (run scripts/sync-tailwind-config.mjs)`)
    process.exit(1)
  }
  console.log(`tailwind.config.js is identical in web-shell and ${apps.length} apps`)
} else {
  console.log(differing.length ? `updated: ${differing.join(', ')}` : 'all copies already match')
}

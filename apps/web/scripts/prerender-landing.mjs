// Writes the landing as real HTML after `vite build` (docs/deploy.md):
//   dist/app.html    the plain app shell, served for the app's routes (vercel.json)
//   dist/404.html    the same shell, served with a 404 for any other path
//   dist/index.html  the shell with the landing's head and prerendered body
//   dist/vote.html, dist/ranking.html  the plain shell with that page's own head
//   dist/assets/vote-boot-<hash>.js  Vote's boot script (src/lib/vote-boot-feed.ts)
//   dist/robots.txt, dist/sitemap.xml
// The renderer is built with Vite's SSR mode into .flv-prerender/, outside
// dist/, so it never ships or counts against the JS budgets. It refuses to
// write a landing that makes a claim the alpha can't back, carries inline
// styles (blocked by the CSP) or lost the page's CSP meta.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build, loadEnv } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = new URL('../dist/', import.meta.url)
const outDir = new URL('../.flv-prerender/', import.meta.url)
const mode = process.env.MODE ?? 'production'

await build({
  root,
  mode,
  logLevel: 'warn',
  build: {
    ssr: 'src/prerender/landing.tsx',
    outDir: fileURLToPath(outDir),
    emptyOutDir: true,
    copyPublicDir: false,
    rollupOptions: { output: { entryFileNames: 'landing.mjs' } },
  },
})

const landing = await import(pathToFileURL(fileURLToPath(new URL('landing.mjs', outDir))).href)
const env = { ...process.env, ...loadEnv(mode, fileURLToPath(new URL('../../../', import.meta.url)), 'VITE_') }
const origin = landing.siteOrigin({ env })
const indexable = landing.siteIndexable({ env })

const shell = readFileSync(new URL('index.html', dist), 'utf8')
const failures = []

if (shell.includes('id="flv-static"')) {
  failures.push('dist/index.html is already prerendered: run `vite build` first')
}

const { head, body } = landing.renderLanding({ origin })
const poster = landing.HERO_POSTER
const preload = `    <link rel="preload" as="image" href="${poster.src(800)}" imagesrcset="${landing.heroPosterSrcSet()}" imagesizes="${poster.sizes}" fetchpriority="high" />`
// The faces the landing's first screen is set in (body Outfit 400 and 500,
// headings Inter Tight 800). In before the first paint, the app's render over
// the prerendered page repaints its largest text at the same size, so LCP is
// that first paint: ~1.9 s, not ~5 s, on Slow 4G (beta audit P2-2). Only on
// the landing: the app routes paint from script, and there these ~50 KiB held
// the first paint back ~0.3 s. The fallbacks in styles.css keep any swap from
// moving the text.
const LANDING_FONTS = [/^outfit-latin-400-normal-[\w-]+\.woff2$/, /^outfit-latin-500-normal-[\w-]+\.woff2$/, /^inter-tight-latin-800-normal-[\w-]+\.woff2$/]
const assets = readdirSync(new URL('assets/', dist))
const fonts = LANDING_FONTS.map((pattern) => assets.find((file) => pattern.test(file)))
if (fonts.some((file) => !file)) failures.push(`a landing font is missing from dist/assets: ${LANDING_FONTS.filter((_, i) => !fonts[i]).join(', ')}`)
const fontPreloads = fonts
  .filter(Boolean)
  .map((file) => `    <link rel="preload" as="font" type="font/woff2" href="/assets/${file}" crossorigin />`)
  .join('\n')
const html = landing.injectBeforeRoot({
  shell: landing.replaceSiteHead({ shell, head: `${head}\n${preload}\n${fontPreloads}` }),
  html: body,
})

// Guards: what the page says and how it is built.
const text = body
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;|&#39;/g, "'")
  .replace(/&amp;/g, '&')
for (const value of [text, ...landing.allLandingStrings()]) {
  const found = landing.findForbiddenClaim({ text: value })
  if (found) failures.push(`forbidden claim (${found.what}): "${found.match}"`)
}
if (/\sstyle="/.test(body)) failures.push('inline style attribute in the prerendered body (blocked by the CSP)')
if (/<canvas\b/.test(body)) failures.push('a canvas in the prerendered body')
if (/\/stills\//.test(body)) failures.push('an uncleared still in the prerendered body')
if ((body.match(/<h1\b/g) ?? []).length !== 1) failures.push('the landing must have exactly one h1')
if (/http-equiv="Content-Security-Policy"/.test(shell) && !/http-equiv="Content-Security-Policy"/.test(html)) {
  failures.push('the CSP meta was lost')
}
const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
try {
  JSON.parse(ld?.[1] ?? '')
} catch {
  failures.push('the JSON-LD does not parse')
}

// Vite's manifest, for the routes' preloads; read here and removed below, so it never ships.
const manifestFile = new URL('.vite/manifest.json', dist)
let manifest = {}
try {
  manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
} catch {
  failures.push('dist/.vite/manifest.json is missing: vite.config.ts sets build.manifest')
}
const routePreloads = Object.fromEntries(landing.HEAD_ROUTES.map((path) => [path, landing.routePreloads({ manifest, path })]))
for (const path of landing.HEAD_ROUTES) {
  if (!routePreloads[path]) failures.push(`no code for ${path} in the build manifest`)
}

// Vote's boot script: built on its own, with none of the app's config or
// chunking, so it stays one small file with no imports. It starts the feed
// and the top picture beside the entry (src/lib/vote-boot-feed.ts). Only
// where Vote is the signed-in feed: the guest build shows sample looks.
let bootFile = null
if (landing.AUTH_REQUIRED) {
  const output = await build({
    root,
    mode,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    build: {
      write: false,
      minify: true,
      rolldownOptions: { input: 'src/boot/vote-boot.ts', output: { format: 'es' } },
    },
  })
  const chunks = (Array.isArray(output) ? output : [output]).flatMap((result) => result.output).filter((file) => file.type === 'chunk')
  if (chunks.length !== 1 || chunks[0].imports.length > 0 || chunks[0].dynamicImports.length > 0) {
    failures.push(`the Vote boot script must build to one file with no imports, got ${chunks.map((chunk) => chunk.fileName).join(', ')}`)
  } else {
    const code = chunks[0].code
    bootFile = landing.bootScriptFile({ hash: createHash('sha256').update(code).digest('base64url').slice(0, 8) })
    writeFileSync(new URL(bootFile, dist), code)
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`::error::prerender-landing: ${failure}`)
  process.exit(1)
}

const appShell = landing.absoluteShellImages({ shell, origin })
writeFileSync(new URL('app.html', dist), appShell)
// Paths that aren't app routes (vercel.json lists them) get this, with a
// real 404 status: the app shell, which shows its own not-found page.
writeFileSync(new URL('404.html', dist), appShell)
// Vote and Ranking: the plain shell with their own title, description,
// canonical and card (src/lib/route-heads.ts), routed in vercel.json, and
// their code preloaded beside the entry (`routePreloads`).
for (const path of landing.HEAD_ROUTES) {
  const head = `${landing.routeHead({ origin, path })}\n${routePreloads[path]}`
  let page = landing.replaceSiteHead({ shell: appShell, head })
  if (path === '/vote' && bootFile) {
    page = landing.withBootScript({ html: page, file: bootFile })
    if (!page) {
      console.error('::error::prerender-landing: no entry script in the shell for Vote\'s boot script to go before')
      process.exit(1)
    }
  }
  writeFileSync(new URL(landing.routeHeadFile({ path }), dist), page)
}
writeFileSync(new URL('index.html', dist), html)
writeFileSync(new URL('robots.txt', dist), landing.robotsTxt({ origin, indexable }))
writeFileSync(new URL('sitemap.xml', dist), landing.sitemapXml({ origin }))
rmSync(outDir, { recursive: true, force: true })
rmSync(new URL('.vite/', dist), { recursive: true, force: true })

console.log(`prerender-landing: ${Math.round(html.length / 1024)} KiB landing for ${origin}${indexable ? '' : ' (not indexable)'}`)

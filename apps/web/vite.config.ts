import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { defineConfig, type Plugin } from 'vitest/config'

import { assertDeployEnv } from './src/lib/build-env.ts'
import { securityHeaders, supabaseMetaPolicy, supabaseOrigin } from './src/lib/security-headers.ts'
import { R3F_CATALOGUE, catalogueExtendCall } from './src/lib/three-catalogue.ts'

/** The repo root: .env files live there, shared by every app in the workspace. */
const ENV_DIR = fileURLToPath(new URL('../..', import.meta.url))

async function incomingToRequest({
  req,
}: {
  req: IncomingMessage
}): Promise<Request> {
  const host = req.headers.host ?? 'localhost'
  const url = `http://${host}${req.originalUrl ?? req.url ?? '/'}`
  const headers = new Headers()

  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item)
      }
    } else if (value) {
      headers.set(key, value)
    }
  }

  const method = req.method ?? 'GET'

  if (method === 'GET' || method === 'HEAD') {
    return new Request(url, { method, headers })
  }

  const chunks: Buffer[] = []

  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }

  return new Request(url, {
    method,
    headers,
    body: Buffer.concat(chunks),
    duplex: 'half',
  } as RequestInit)
}

async function dispatchApi({ request }: { request: Request }) {
  const { pathname } = new URL(request.url)

  if (pathname === '/api/flp' || pathname.startsWith('/api/flp/')) {
    const { handleFlpRequest } = await import('./src/lib/flp-api/server.ts')
    return handleFlpRequest({ request })
  }

  if (pathname === '/api/og') {
    const { GET } = await import('./api/og.ts')
    return GET(request)
  }

  if (pathname === '/api/og-page') {
    const { GET } = await import('./api/og-page.ts')
    return GET(request)
  }

  if (pathname === '/api/waitlist') {
    const { POST } = await import('./api/waitlist.ts')

    if (request.method === 'POST') {
      return POST(request)
    }
  }

  if (pathname === '/api/health') {
    const { GET } = await import('./api/health.ts')
    return GET(request)
  }

  if (pathname === '/api/errors' && request.method === 'POST') {
    const { POST } = await import('./api/errors.ts')
    return POST(request)
  }

  if (pathname === '/api/events') {
    const { POST } = await import('./api/events.ts')

    if (request.method === 'POST') {
      return POST(request)
    }
  }

  if (pathname === '/api/designs') {
    const { GET, POST } = await import('./api/designs.ts')

    if (request.method === 'GET') {
      return GET(request)
    }

    if (request.method === 'POST') {
      return POST(request)
    }
  }

  return Response.json({ error: 'Not found' }, { status: 404 })
}

async function handleApiRequest({
  req,
  res,
  next,
  headers,
}: {
  req: IncomingMessage
  res: ServerResponse
  next: () => void
  headers: Record<string, string>
}) {
  const url = req.originalUrl ?? req.url ?? ''
  // `/s/:slug` is served by the share page for everyone, as on Vercel (#182).
  const isSharePage = /^\/s\/[^/?.]+\/?(\?.*)?$/.test(url)

  if (!url.startsWith('/api/') && !isSharePage) {
    next()
    return
  }

  try {
    const request = await incomingToRequest({ req })
    const response = isSharePage
      ? await (await import('./src/lib/flp-api/share-page.ts')).handleSharePage({ request })
      : await dispatchApi({ request })

    res.statusCode = response.status
    // Vercel adds vercel.json headers to function responses too.
    for (const [key, value] of Object.entries(headers)) {
      res.setHeader(key, value)
    }
    response.headers.forEach((value, key) => {
      res.setHeader(key, value)
    })
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch {
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: 'The board could not load' }))
  }
}

/** The plain app shell beside the prerendered landing (scripts/prerender-landing.mjs). */
const APP_SHELL = '/app.html'

/** A page load that isn't the landing, a file, the API or a shared design. */
function isAppNavigation({ req }: { req: IncomingMessage }) {
  const url = req.url ?? '/'
  const pathname = url.split('?')[0] ?? '/'

  return (
    (req.method === 'GET' || req.method === 'HEAD') &&
    pathname !== '/' &&
    pathname !== '/index.html' &&
    !pathname.startsWith('/api/') &&
    !pathname.startsWith('/s/') &&
    !/\.[a-z0-9]+$/i.test(pathname) &&
    (req.headers.accept ?? '').includes('text/html')
  )
}

function flvApiPlugin({
  headers,
  previewHeaders,
}: {
  headers: Record<string, string>
  previewHeaders: Record<string, string>
}): Plugin {
  return {
    name: 'flv-api',
    config(_config, { mode }) {
      // Server-only SUPABASE_* values from .env.local for the dev API, the
      // way Vercel provides them in production. Never exposed to the client.
      // VITE_FLP_REQUIRE_AUTH tells the guest board whether it is closed (#144).
      for (const [key, value] of Object.entries(
        loadEnv(mode, ENV_DIR, ['SUPABASE_', 'VITE_FLP_REQUIRE_AUTH']),
      )) {
        process.env[key] ??= value
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // Dev has no prerendered landing: the source index.html is the shell.
        if (req.url === APP_SHELL) {
          req.url = '/index.html'
        }

        void handleApiRequest({ req, res, next, headers })
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        // As on Vercel: dist/index.html is the prerendered landing, so every
        // other page is served the plain shell (docs/deploy.md).
        if (isAppNavigation({ req })) {
          req.url = APP_SHELL
        }

        void handleApiRequest({ req, res, next, headers: previewHeaders })
      })
    },
  }
}

/**
 * The page narrows the deployed policy's Supabase wildcard to the
 * configured project (Q02 #187); see src/lib/security-headers.ts.
 */
function supabaseCspPlugin({ supabase }: { supabase: string | null }): Plugin {
  return {
    name: 'flv-supabase-csp',
    transformIndexHtml() {
      return supabase
        ? [
            {
              tag: 'meta',
              attrs: { 'http-equiv': 'Content-Security-Policy', content: supabaseMetaPolicy({ supabase }) },
              injectTo: 'head-prepend',
            },
          ]
        : []
    },
  }
}

/** R3F's `<Canvas>` registers the whole three namespace as JSX elements; see src/lib/three-catalogue.ts. */
const R3F_EXTEND_ALL = 'extend(THREE)'

/**
 * Swaps that registration for the classes the app renders, so the bundler
 * can drop the rest of three.js (about 37 KiB gzip). A Rolldown plugin, so
 * the same one runs in the build and in the dev server's dependency
 * pre-bundle, where Vite plugins don't: e2e on the dev server then catches
 * an element left out. Fails loudly if an R3F upgrade moves the call.
 */
function r3fCatalogue(): Plugin {
  return {
    name: 'flv-r3f-catalogue',
    transform: {
      filter: { id: /[\\/]@react-three[\\/]fiber[\\/]dist[\\/]react-three-fiber\.esm\.js$/ },
      handler(code) {
        if (!code.includes(R3F_EXTEND_ALL)) {
          throw new Error(`flv-r3f-catalogue: ${R3F_EXTEND_ALL} is gone from React Three Fiber; update vite.config.ts and src/lib/three-catalogue.ts`)
        }

        return { code: code.replace(R3F_EXTEND_ALL, catalogueExtendCall({ classes: R3F_CATALOGUE })), map: null }
      },
    },
  }
}

/**
 * Puts everything the entry imports statically into one chunk (P4, 6 Dec).
 *
 * Rolldown splits a module shared by the entry and a lazy route into its
 * own common chunk even though the entry has always loaded it by then, so
 * every page's first download was the entry plus 16 small chunks, and the
 * all-JS budget paid each one's gzip header and lost dictionary. Grouping
 * the entry's static import graph gives one first-load file, about 4 KiB
 * smaller, and about 9 KiB off all JS. Lazy routes keep their own chunks.
 *
 * lucide-react's index re-exports every icon; following it would pull every
 * icon any page uses into the entry, so icons are left to automatic
 * chunking. `generateBundle` refuses a build where a chunk the entry imports
 * imports the entry back, which could run code before the entry has set up
 * what it needs.
 */
function firstLoadChunk(): { plugin: Plugin; name: (id: string) => string | null } {
  const firstLoad = new Set<string>()
  const CHUNK = 'index'

  return {
    name: (id) => (firstLoad.has(id) ? CHUNK : null),
    plugin: {
      name: 'flv-first-load-chunk',
      apply: 'build',
      buildEnd() {
        firstLoad.clear()
        const stack = [...this.getModuleIds()].filter((id) => this.getModuleInfo(id)?.isEntry)

        while (stack.length > 0) {
          const id = stack.pop()!

          if (firstLoad.has(id)) {
            continue
          }

          firstLoad.add(id)

          if (/[\\/]lucide-react[\\/]dist[\\/]esm[\\/]lucide-react\.mjs$/.test(id)) {
            continue
          }

          stack.push(...(this.getModuleInfo(id)?.importedIds ?? []))
        }
      },
      generateBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter((output) => output.type === 'chunk')

        for (const entry of chunks.filter((chunk) => chunk.isEntry)) {
          for (const imported of entry.imports) {
            const chunk = chunks.find((candidate) => candidate.fileName === imported)

            if (chunk?.imports.includes(entry.fileName)) {
              this.error(`flv-first-load-chunk: ${imported} and the entry ${entry.fileName} import each other`)
            }
          }
        }
      },
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const viteEnv = loadEnv(mode, ENV_DIR, 'VITE_')
  const supabase = supabaseOrigin({ url: viteEnv.VITE_SUPABASE_URL })

  if (command === 'build') {
    assertDeployEnv({ env: { VERCEL: process.env.VERCEL, ...viteEnv } })
  }

  // Vite's dev client injects its React refresh preamble and CSS inline;
  // a per-start nonce lets them run under the same policy as production.
  const devNonce = command === 'serve' ? crypto.randomUUID().replaceAll('-', '') : undefined

  const headers = securityHeaders({ supabase, devNonce })
  const previewHeaders = securityHeaders({ supabase })
  const firstLoad = firstLoadChunk()

  return {
    envDir: ENV_DIR,
    html: devNonce ? { cspNonce: devNonce } : {},
    server: { headers },
    preview: { headers: previewHeaders },
    plugins: [
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
      }),
      react(),
      tailwindcss(),
      flvApiPlugin({ headers, previewHeaders }),
      supabaseCspPlugin({ supabase }),
      r3fCatalogue(),
      firstLoad.plugin,
    ],
    optimizeDeps: {
      rolldownOptions: { plugins: [r3fCatalogue()] },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: { groups: [{ name: firstLoad.name }] },
        },
      },
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
    },
  }
})

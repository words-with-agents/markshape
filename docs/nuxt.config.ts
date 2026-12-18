import { cp, mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { detectHost } from 'vite-hub'

// Local builds and CI run on Node with SQLite. A Cloudflare build (Workers Builds sets WORKERS_CI, `vitehub deploy
// --host cloudflare` sets VITEHUB_HOST) targets D1 and KV, and `pnpm run deploy` applies D1 migrations and uploads the
// Worker.
const host = detectHost() ?? 'node'

const root = new URL('./', import.meta.url)
const repo = new URL('../', root)
const generated = new URL('.generated/public/', root)

// The brand files, from where the README shows them, so the site and the README can't drift apart.
const brand = ['logo.svg', 'favicon.svg']

export default defineNuxtConfig({
  modules: [
    'vite-hub/nuxt',
    'vite-hub/docs/nuxt',
    'vite-doctor/nuxt',
    async (_, nuxt) => {
      await rm(generated, { recursive: true, force: true })
      await mkdir(generated, { recursive: true })
      for (const file of brand)
        await cp(new URL(`.github/assets/${file}`, repo), new URL(file, generated))
      nuxt.options.nitro.publicAssets ??= []
      nuxt.options.nitro.publicAssets.push({ dir: fileURLToPath(generated), maxAge: 60 * 60 * 24 })
    },
  ],
  app: {
    head: {
      link: [{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }],
    },
  },
  docs: {
    site: {
      name: 'markshape',
      url: 'https://markshape.wordswithagents.com',
      description: 'One schema per Markdown component: it checks the Markdown, types the renderer props, writes the agent instructions and writes Markdown back from data.',
      logo: { light: '/logo.svg' },
    },
    // The header links beside the logo. ViteHub Docs names the first one "Docs" and the rest by their labels.
    start: {
      section: 'guide',
      links: [
        { label: 'Guide', to: '/guide' },
        { label: 'Atoms', to: '/guide/atoms' },
        { label: 'Integrations', to: '/integrations/comark' },
      ],
    },
    github: { repo: 'words-with-agents/markshape', dir: 'docs/content' },
    socials: [
      { label: 'markshape on npmx', icon: 'i-lucide-package', to: 'https://npmx.dev/package/markshape' },
      { label: '@_onmax on X', icon: 'i-simple-icons-x', to: 'https://x.com/_onmax' },
    ],
    seoAudit: 'error',
    // The install tabs' order and logos.
    parser: 'parser.ts',
  },
  vitehub: {
    name: 'markshape-docs',
    // The deploy unit creates the `markshape-docs` D1 database and KV namespace and replaces the two placeholder IDs.
    database: host === 'cloudflare'
      ? { driver: 'cloudflare', databaseName: 'markshape-docs', databaseId: 'MARKSHAPE_DOCS_D1_DATABASE_ID', migrateOnDeploy: true }
      : true,
    kv: host === 'cloudflare'
      ? { driver: 'cloudflare', namespaceName: 'markshape-docs', namespaceId: 'MARKSHAPE_DOCS_KV_NAMESPACE_ID' }
      : true,
    console: true,
  },
  nitro: {
    cloudflare: {
      wrangler: {
        routes: [
          { pattern: 'markshape.wordswithagents.com', custom_domain: true },
        ],
        workers_dev: false,
        // The Worker verifies requests from the ViteHub Console with this public key. The deploy unit links the site
        // in the Console and replaces the placeholder name and value with the ones the Console gives.
        vars: {
          VITEHUB_CONSOLE_KEY_PLACEHOLDER: 'MARKSHAPE_DOCS_CONSOLE_PUBLIC_KEY',
        },
      },
    },
  },
  fonts: {
    // The ViteHub theme names Geist only in --font-sans and --font-mono, which @nuxt/fonts 1.x doesn't scan.
    families: ['Geist', 'Geist Mono'].map(name => ({
      name,
      provider: 'google',
      weights: ['400 700'],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      global: true,
    })),
  },
  compatibilityDate: '2026-11-01',
})

import { cp, mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { detectHost } from 'vite-hub'

const host = detectHost() ?? 'node'
const root = new URL('./', import.meta.url)
const repo = new URL('../', root)
const generated = new URL('.generated/public/', root)

export default defineNuxtConfig({
  modules: [
    'vite-hub/nuxt',
    'vite-hub/docs/nuxt',
    'vite-doctor/nuxt',
    async (_, nuxt) => {
      await rm(generated, { recursive: true, force: true })
      await mkdir(generated, { recursive: true })
      for (const file of ['logo.svg', 'favicon.svg'])
        await cp(new URL(`.github/assets/${file}`, repo), new URL(file, generated))
      nuxt.options.nitro.publicAssets ??= []
      nuxt.options.nitro.publicAssets.push({ dir: fileURLToPath(generated), maxAge: 60 * 60 * 24 })
    },
  ],
  app: {
    head: { link: [{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }] },
  },
  docs: {
    site: {
      name: 'markshape',
      url: 'https://markshape.wordswithagents.com',
      description: 'One schema per Markdown component: it checks the Markdown, types the renderer props, writes the agent instructions and writes Markdown back from data.',
      logo: { light: '/logo.svg' },
    },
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
    parser: 'parser.ts',
  },
  vitehub: {
    name: 'markshape-docs',
    // IDs pinned for clean Cloudflare Workers Builds checkouts without .vitehub/provision.json.
    database: host === 'cloudflare'
      ? { driver: 'cloudflare', databaseName: 'markshape-docs', databaseId: '9f2558db-f954-4f0d-aa95-71805a9464d5', migrateOnDeploy: true }
      : true,
    kv: host === 'cloudflare'
      ? { driver: 'cloudflare', namespaceName: 'markshape-docs', namespaceId: '68a77e236caa4897a76abc10c5071344' }
      : true,
    console: true,
  },
  nitro: {
    cloudflare: {
      wrangler: {
        routes: [{ pattern: 'markshape.wordswithagents.com', custom_domain: true }],
        workers_dev: false,
        vars: { VITEHUB_CONSOLE_KEY_CONSOLE_BDA73A50: 'ipbuzgYpAd4OvxgjoOmsr0x5Un06PsLwaRZKO__2rf8' },
      },
    },
  },
  fonts: {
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

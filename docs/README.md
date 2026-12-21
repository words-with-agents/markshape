# Deploy the docs site

Connect the repo to the `markshape-docs` Worker in Cloudflare Workers Builds using the repo root (for the lockfile), Node from [`.node-version`](../.node-version) and pnpm from root `package.json`:

- **Build command:** `pnpm --filter markshape-docs build`
- **Deploy command:** `pnpm --filter markshape-docs run deploy` (applies D1 migrations, then deploys)

`nuxt.config.ts` pins the D1/KV IDs for clean checkouts and sets the ViteHub Console public key. The Workers Builds API token must include **D1: Edit**; keep private keys out of the repo.

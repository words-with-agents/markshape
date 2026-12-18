# Deploy the docs site

In [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), connect the repository to the `markshape-docs` Worker. Use the repository root as the root directory so the build can use the workspace lockfile. Use the Node.js version pinned in [`.node-version`](../.node-version) and the pnpm version pinned in the root `package.json`.

| Setting | Command |
| --- | --- |
| Build command | `pnpm --filter markshape-docs build` |
| Deploy command | `pnpm --filter markshape-docs run deploy` |

Before the first build, create or locate the `markshape-docs` D1 database and KV namespace. Put their IDs in `nuxt.config.ts`, in place of `MARKSHAPE_DOCS_D1_DATABASE_ID` and `MARKSHAPE_DOCS_KV_NAMESPACE_ID`.

Configure a Workers Builds API token scoped to the target account with the permissions required to deploy the Worker **and** D1 Write (shown as **D1: Edit** when creating the token). The default build token does not have D1 Write. Use the workspace deploy command instead of the default `wrangler deploy`: the workspace script applies pending D1 migrations without prompting and uploads the Worker only if the migration command succeeds.

Link the site in the ViteHub Console, then replace the `VITEHUB_CONSOLE_KEY_PLACEHOLDER` var in `nuxt.config.ts` with the name and public value the Console gives. Do not put the private key on the Worker. Keep credentials out of the repository.

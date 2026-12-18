::tutorial-step{title="Install and enable Channels"}
## Install and enable Channels

Add Channels. It serves the webhook route itself:

```bash pm [commands/install]
pnpm add @vite-hub/channels
```

:::details{summary="How ViteHub finds Channel files"}
It reads every file in `server/channels`.
:::
::

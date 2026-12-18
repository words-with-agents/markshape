::callout{type="warn" title="Upgrading from v10?"}
Move the source config before you update.

```ts title="lib/source.ts"
export const source = loader({ baseUrl: "/docs" });
```
::

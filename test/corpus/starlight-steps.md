::steps

1. Create a TypeScript file exporting your DocSearch configuration.

   ```ts
   // src/config/docsearch.ts
   export default { appId: "YOUR_APP_ID" };
   ```

2. Pass the path to your configuration file to the Starlight DocSearch plugin in `astro.config.mjs`.
::

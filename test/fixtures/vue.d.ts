// A single-file component, for the type checker: `vite.config.ts` compiles the real one.
declare module "*.vue" {
  import type { Component } from "vue";

  const component: Component;
  export default component;
}

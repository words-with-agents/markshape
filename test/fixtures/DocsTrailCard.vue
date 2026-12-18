<script setup lang="ts">
import { Nodes, propsOf } from "markshape/vue";
import { TrailCard } from "../../examples/basic/markshape.config.ts";

defineProps(propsOf(TrailCard));
</script>

<template>
  <article :data-variant="variant">
    <h2>
      <a v-if="href" :href="href">{{ title }}</a>
      <template v-else>{{ title }}</template>
    </h2>
    <dl>
      <div v-for="s in stats" :key="s.label">
        <dt>{{ s.label }}</dt>
        <dd><Nodes :of="s.value" /></dd>
      </div>
    </dl>
    <slot />
  </article>
</template>

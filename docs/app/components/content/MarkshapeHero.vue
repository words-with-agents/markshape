<script setup lang="ts">
// `::markshape-hero`: the headline and the pitch, a prompt for agents (`#agents`) and an install line for people
// (`#humans`), and the ways in. Beside them, one frame: a block with a mistake (`#code`) and the sentence markshape
// reports for it (`#output`).

const slots = useSlots()

const tabs = [
  { slot: 'agents', label: 'For agents' },
  { slot: 'humans', label: 'For humans' },
].filter(tab => slots[tab.slot])
const tab = ref(tabs[0]?.slot)

const tabIds = useId()
const tabButtons = useTemplateRef<HTMLButtonElement[]>('tabButtons')

// Arrow keys, Home and End move between tabs, as the ARIA tabs pattern does.
function onTabKey(event: KeyboardEvent, index: number) {
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  const target = (next + tabs.length) % tabs.length
  tab.value = tabs[target]!.slot
  tabButtons.value?.[target]?.focus()
}
</script>

<template>
  <section class="ms-hero">
    <div class="ms-hero-copy">
      <slot />

      <div v-if="tabs.length" class="ms-hero-tabs">
        <div role="tablist" aria-label="Start with markshape" class="ms-hero-tablist">
          <button
            v-for="(item, index) in tabs"
            :id="`${tabIds}-tab-${item.slot}`"
            :key="item.slot"
            ref="tabButtons"
            type="button"
            role="tab"
            class="ms-hero-tab"
            :aria-selected="tab === item.slot"
            :aria-controls="`${tabIds}-panel-${item.slot}`"
            :tabindex="tab === item.slot ? 0 : -1"
            @click="tab = item.slot"
            @keydown="onTabKey($event, index)"
          >
            {{ item.label }}
          </button>
        </div>
        <div
          v-for="item in tabs"
          v-show="tab === item.slot"
          :id="`${tabIds}-panel-${item.slot}`"
          :key="item.slot"
          role="tabpanel"
          class="ms-hero-panel docs-content"
          :aria-labelledby="`${tabIds}-tab-${item.slot}`"
        >
          <slot :name="item.slot" />
        </div>
      </div>

      <div class="ms-hero-links">
        <UButton to="/guide/installation" color="primary" size="lg" trailing-icon="i-lucide-arrow-right">
          Get started
        </UButton>
        <UButton to="https://github.com/words-with-agents/markshape" target="_blank" color="neutral" variant="outline" size="lg" icon="i-simple-icons-github">
          GitHub
        </UButton>
      </div>
    </div>

    <div class="ms-term" role="group" aria-label="A block with a mistake and the issue markshape reports">
      <div class="ms-term-bar">
        <span class="ms-term-lights" aria-hidden="true"><i /><i /><i /></span>
        <span class="ms-term-title">trails.md</span>
      </div>
      <div class="ms-term-code docs-content">
        <slot name="code" />
      </div>
      <div class="ms-term-bar">
        <span class="ms-term-title">issue</span>
      </div>
      <div class="ms-term-code docs-content">
        <slot name="output" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.ms-hero {
  display: grid;
  /* minmax(0, …) so a long line in a code block scrolls inside its frame instead of widening the column. */
  grid-template-columns: minmax(0, 1fr);
  gap: 2.5rem;
  align-items: center;
  width: 100%;
  max-width: 76rem;
  margin-inline: auto;
  padding: 2.5rem 1rem 3.5rem;
}

@media (min-width: 40rem) {
  .ms-hero {
    padding-inline: 1.5rem;
  }
}

@media (min-width: 64rem) {
  .ms-hero {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 4rem;
    padding-block: 4.5rem 4rem;
  }
}

.ms-hero-copy > :deep(h1) {
  margin: 0;
  color: var(--ui-text-highlighted);
  font-size: clamp(2.5rem, 6vw, 3.75rem);
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.03em;
  text-wrap: balance;
}

.ms-hero-copy > :deep(p) {
  max-width: 60ch;
  margin-top: 1.25rem;
  color: var(--ui-text-muted);
  font-size: 1.125rem;
  text-wrap: pretty;
}

/* The audience switch and its snippet share one frame, drawn like the docs' code frames: the switch is the frame's
   header, and the code block or install tabs inside drop their own frame. */
.ms-hero-tabs {
  max-width: 36rem;
  margin-top: 1.75rem;
  overflow: hidden;
  border: 1px solid var(--ui-border);
  border-radius: calc(var(--ui-radius) * 2);
  background: var(--ui-bg-muted);
}

.ms-hero-tablist {
  display: flex;
  gap: 0.125rem;
  padding: 0.375rem;
  border-bottom: 1px solid var(--ui-border);
}

.ms-hero-tab {
  padding: 0.3125rem 0.75rem;
  border-radius: 0.4375rem;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.15s, background-color 0.15s, box-shadow 0.15s;
}

@media (hover: hover) {
  .ms-hero-tab:hover {
    color: var(--ui-text-highlighted);
  }
}

.ms-hero-tab[aria-selected="true"] {
  background: var(--ui-bg);
  color: var(--ui-text-highlighted);
  box-shadow: inset 0 0 0 1px var(--ui-border-accented);
}

/* The docs give code frames a block margin and a lit top edge; inside these frames a header line is the only line
   above the code. */
:is(.ms-hero-panel, .ms-term-code) > :deep(*) {
  margin-block: 0;
}

:is(.ms-hero-panel, .ms-term-code) :deep(:is(.ck, .ct)) {
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

:is(.ms-hero-panel, .ms-term-code) :deep(:is(.ck, .ct))::before {
  display: none;
}

/* The prompt's "text" label says nothing, so its bar leaves the code and its copy button sits at the right end of the
   audience switch, in the frame's header. The install tabs keep their copy button in their own tab row. */
.ms-hero-panel :deep(.ck-title) {
  display: none;
}

.ms-hero-panel > :deep(div.ck) {
  --_ck-bar: 0.375rem;
  position: static;
}

.ms-hero-panel > :deep(div.ck) > .ck-bar {
  --_comark-border: transparent;
  top: 0;
  right: 0;
  left: auto;
  height: calc(2 * 0.375rem + 1.8125rem);
  padding: 0 0.375rem;
  background: transparent;
}

/* comark pads the code below its bar; here the bar sits in the frame's header or is hidden, so the code starts at
   the top. Two classes ahead of the frame outrank comark's `div.ck:not(…) > pre`. */
.ms-hero .ms-hero-panel > :deep(div.ck) > pre,
.ms-term .ms-term-code > :deep(div.ck) > pre {
  padding-top: 0.8rem;
}

/* The agent prompt is prose for copying, so it wraps instead of scrolling out of the box. */
.ms-hero-panel :deep(pre) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.ms-hero-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 1.75rem;
}

/* One frame: the Markdown on top, its issue below, each under a title bar. */
.ms-term {
  overflow: hidden;
  border: 1px solid var(--ui-border);
  border-radius: calc(var(--ui-radius) * 2);
  background: var(--ui-bg-muted);
}

.ms-term-bar {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--ui-border);
}

.ms-term-code + .ms-term-bar {
  border-top: 1px solid var(--ui-border);
}

.ms-term-lights {
  display: flex;
  gap: 0.375rem;
}

.ms-term-lights i {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 9999px;
  background: var(--ui-border-accented);
}

.ms-term-title {
  color: var(--ui-text-muted);
  font-family: var(--font-mono);
  font-size: 0.75rem;
}

/* The code is there to read, not to copy: the copy button and the language label go. */
.ms-term-code :deep(.ck-bar) {
  display: none;
}
</style>

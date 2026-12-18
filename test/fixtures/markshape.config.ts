// The config `test/cli.test.ts` runs the built bin with, in this folder. Node strips the types
// of `src/` as it loads it, so the schemas need no build.
import * as m from "../../src/index.ts";
import { TrailCard } from "./trail-card.ts";

const Question = m.block("question", {
  fragments: {
    title: m.heading(m.text(), { depth: 2 }),
    answer: m.pipe(m.richText(), m.minLength(1)),
  },
});

export default m.defineConfig({
  blocks: [TrailCard],
  files: {
    "faq.md": { schema: Question, split: "h2" },
    "marmot-ridge.md": TrailCard,
    "skill.md": m.frontmatter({ name: m.string(), description: m.string() }),
  },
});

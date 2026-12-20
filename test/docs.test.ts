// Smoke tests against the built package subpaths and the docs TrailCard renderers.
import * as m from "markshape";
import { comark } from "markshape/comark";
import { fromDescription, toDescription } from "markshape/description";
import { jsonRender, toCatalog } from "markshape/json-render";
import { markdown } from "markshape/markdown";
import { openui, toLibrarySpec } from "markshape/openui";
import { Nodes as ReactNodes, type Props as ReactProps } from "markshape/react";
import { Nodes as VueNodes } from "markshape/vue";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRawSnippet } from "svelte";
import { render as renderSvelte } from "svelte/server";
import { expect, test } from "vite-plus/test";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import SvelteTrailCard from "./fixtures/DocsTrailCard.svelte";
import VueTrailCard from "./fixtures/DocsTrailCard.vue";

export const TrailCard = m.block("trail-card", {
  description: "Trail name, then one stat per line as Label: value.",
  props: {
    href: m.optional(m.pipe(m.string(), m.url())),
    variant: m.optional(m.picklist(["plain", "outline"]), "plain"),
  },
  fragments: {
    title: m.heading(),
    stats: m.pipe(
      m.list(m.entry({ label: m.text(), value: m.richText() })),
      m.minLength(1),
      m.maxLength(4),
    ),
    body: m.richText(),
  },
  example: {
    href: "/routes/marmot-ridge",
    variant: "outline",
    title: "Marmot Ridge",
    stats: [{ label: "Distance", value: [["strong", {}, "8"], " km"] }],
    body: [],
  },
});
export type Trail = m.InferOutput<typeof TrailCard>;

const fence = `::trail-card{variant="outline" href="/routes/marmot-ridge"}
## Marmot Ridge

Download [the map](/maps/marmot.pdf) before you lose signal.

- Distance: **8** km
- Climb: 320 m
::`;

const html =
  '<article data-variant="outline">' +
  '<h2><a href="/routes/marmot-ridge">Marmot Ridge</a></h2>' +
  "<dl><div><dt>Distance</dt><dd><strong>8</strong> km</dd></div>" +
  "<div><dt>Climb</dt><dd>320 m</dd></div></dl>" +
  '<p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p></article>';

const plain = (markup: string): string =>
  markup
    .replaceAll(/<!--.*?-->/g, "")
    .replaceAll(/>\s+</g, "><")
    .trim();

test("built package subpaths parse, describe, and convert the docs trail card", async () => {
  const [block] = await comark().read(fence);
  const parsed = m.safeParse(TrailCard, block!);
  expect(parsed.success).toBe(true);
  if (!parsed.success) return;

  expect(m.safeParse(fromDescription(toDescription(TrailCard)), block!).output).toEqual(
    parsed.output,
  );
  const md = markdown({ name: "trail-card" });
  expect(m.safeParse(TrailCard, md.read(md.write(block!))[0]!).success).toBe(true);

  expect(Object.keys(toCatalog([TrailCard]))).toEqual(["TrailCard", "Markdown"]);
  const jr = jsonRender({ blocks: [TrailCard] });
  expect(m.safeParse(TrailCard, jr.read(jr.write(block!))[0]!).success).toBe(true);

  expect(Object.keys(toLibrarySpec([TrailCard]).components)).toEqual(["TrailCard", "Markdown"]);
  const oui = openui({ blocks: [TrailCard] });
  expect(m.safeParse(TrailCard, oui.read(oui.write(block!))[0]!).success).toBe(true);
});

test("the three renderers draw the same docs trail card", async () => {
  const [block] = await comark().read(fence);
  const result = m.safeParse(TrailCard, block!);
  expect(result.success).toBe(true);
  if (!result.success) return;
  const { body, ...props } = result.output;

  const app = createSSRApp(() => h(VueTrailCard, props, () => h(VueNodes, { of: body })));
  expect(plain(await renderToString(app))).toBe(html);
  const bare = createSSRApp(() => h(VueTrailCard, { title: "Heron Lake", stats: [] }));
  expect(plain(await renderToString(bare))).toBe(
    '<article data-variant="plain"><h2>Heron Lake</h2><dl></dl></article>',
  );

  const ReactCard = ({ variant, href, title, stats, children }: ReactProps<Trail>): ReactNode =>
    createElement(
      "article",
      { "data-variant": variant },
      createElement("h2", null, href ? createElement("a", { href }, title) : title),
      createElement(
        "dl",
        null,
        stats.map((stat) =>
          createElement(
            "div",
            { key: stat.label },
            createElement("dt", null, stat.label),
            createElement("dd", null, createElement(ReactNodes, { of: stat.value })),
          ),
        ),
      ),
      children,
    );
  expect(
    renderToStaticMarkup(createElement(ReactCard, props, createElement(ReactNodes, { of: body }))),
  ).toBe(html);

  const children = createRawSnippet(() => ({
    render: () => '<p>Download <a href="/maps/marmot.pdf">the map</a> before you lose signal.</p>',
  }));
  expect(plain(renderSvelte(SvelteTrailCard, { props: { ...props, children } }).body)).toBe(html);
});

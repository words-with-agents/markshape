import { createMarkdownParser } from "comark";
import { expect, test } from "vite-plus/test";
import { nodes } from "./fixtures/nodes.ts";

export function checkRenderer(
  render: (of: (typeof nodes)[string]["of"]) => string | Promise<string>,
) {
  for (const [name, { of, html }] of Object.entries(nodes)) {
    test(`renders ${name}`, async () => {
      expect(await render(of)).toBe(html);
    });
  }

  test("shows raw HTML from a parsed page as text", async () => {
    const { nodes: of } = await createMarkdownParser()(
      "<div>raw</div>\n\n<!-- hidden -->\n\nHi <b>there</b>",
    );
    const html = await render(of);
    expect(html).toContain("&lt;div>raw&lt;/div>");
    expect(html).toContain("&lt;b>there&lt;/b>");
    expect(html).not.toMatch(/<(div|b)>|hidden/);
  });
}

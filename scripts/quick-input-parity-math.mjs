import assert from "node:assert/strict";
import path from "node:path";

const formula = String.raw`$$
\frac{\sum_{k=1}^{n} k^2}{\sqrt{\pi}} + \begin{pmatrix}\alpha & \beta \\ \gamma & \delta\end{pmatrix}
$$`;
const documentText = (expression) => "Math fixture\n\n" + expression + "\n\nEnd\n";

async function measure(page, selector, screenshot) {
  const math = page.locator(selector).last();
  await math.locator("mjx-mtable").waitFor({ state: "visible" });
  await page.waitForFunction(() => [...(document.getElementById("MJX-CHTML-styles")?.sheet?.cssRules ?? [])].some((rule) => rule.cssText.includes("mjx-mtable")));
  await math.evaluate(async (el) => {
    el.getBoundingClientRect();
    await el.ownerDocument.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  const result = await math.evaluate((el) => {
    const sheet = el.ownerDocument.getElementById("MJX-CHTML-styles").sheet;
    const rules = Array.from(sheet.cssRules, (rule) => rule.cssText);
    const root = el.querySelector("mjx-math");
    const box = root.getBoundingClientRect();
    const unit = parseFloat(getComputedStyle(root).fontSize);
    const glyphs = Array.from(root.querySelectorAll("mjx-c"), (c) => {
      const rect = c.getBoundingClientRect();
      return { cls: c.className, content: getComputedStyle(c, "::before").content,
        x: (rect.x - box.x) / unit, y: (rect.y - box.y) / unit,
        width: rect.width / unit, height: rect.height / unit };
    });
    return { rules, glyphs, width: box.width / unit, height: box.height / unit };
  });
  await math.screenshot({ path: screenshot });
  return result;
}

export async function runMathParity({ main, openDraft, output }) {
  await main.evaluate(async (text) => {
    const file = await app.vault.create("Math comparison.md", text);
    await app.workspace.getLeaf(false).openFile(file, { active: true,
      state: { mode: "source", source: false } });
    app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 });
  }, documentText("$x$"));
  const normalMath = '.workspace-leaf.mod-active .cm-editor mjx-container[jax="CHTML"]';
  await main.locator(normalMath).last().waitFor({ state: "visible" });
  await main.waitForFunction(() => document.getElementById("MJX-CHTML-styles")?.sheet?.cssRules.length);
  const initialRules = await main.evaluate(() => document.getElementById("MJX-CHTML-styles").sheet.cssRules.length);
  const draft = await openDraft();
  await draft.locator(".cm-content").first().click();
  await draft.keyboard.insertText(documentText(formula));
  const base = path.join(path.dirname(output), path.parse(output).name + "-math");
  const child = await measure(draft, '.cm-editor mjx-container[jax="CHTML"]', base + "-draft.png");
  const closed = draft.waitForEvent("close");
  await draft.locator(".fce-quick-input-cancel").evaluate((button) => setTimeout(() => button.click(), 0));
  await closed;
  await main.evaluate((text) => {
    const { editor } = app.workspace.activeLeaf.view;
    editor.setValue(text);
    editor.setCursor({ line: 0, ch: 0 });
  }, documentText(formula));
  const normal = await measure(main, normalMath, base + "-normal.png");
  assert.ok(normal.rules.length > initialRules, "complex expression must introduce new MathJax rules");
  assert.deepEqual(child.rules, normal.rules, "draft must contain complete effective MathJax styles");
  assert.ok(normal.glyphs.length > 10);
  assert.deepEqual(child.glyphs.map(({ cls, content }) => [cls, content]), normal.glyphs.map(({ cls, content }) => [cls, content]));
  const close = (a, b, key) => assert.ok(Math.abs(a - b) < 0.12, key + ": " + a + " vs " + b);
  for (const key of ["width", "height"]) close(child[key], normal[key], key);
  normal.glyphs.forEach((glyph, i) => {
    for (const key of ["x", "y", "width", "height"]) close(child.glyphs[i][key], glyph[key], glyph.cls + "." + key);
  });
  return { formula, initialRules, draft: child, normal, screenshots: [base + "-draft.png", base + "-normal.png"] };
}

import assert from "node:assert/strict";

async function exercise(page, seed, textOf) {
  await page.evaluate(() => (window.electronWindow ?? window.require?.("@electron/remote")?.getCurrentWindow())?.focus());
  await seed(page, "- one");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("two");
  await page.keyboard.press("Tab");
  const indented = await textOf(page);
  await page.keyboard.press("Shift+Tab");
  const unindented = await textOf(page);
  await seed(page, "");
  await page.keyboard.type("[[Parity", { delay: 45 });
  const suggestions = page.locator(".suggestion-container:visible").filter({ hasText: "Parity link target" });
  await suggestions.first().waitFor({ state: "visible" });
  // The previous prefix can already show the same row. Wait until the
  // debounced native query has caught up before dismissing its popup.
  await page.waitForFunction(() => app.workspace.editorSuggest.currentSuggest?.context?.query === "Parity");
  await page.keyboard.press("Escape");
  await suggestions.first().waitFor({ state: "hidden" });
  return { indented, unindented, suggestionsOpened: true, wikilink: await textOf(page) };
}

export async function runEditingParity({ main, openDraft, workspace, seed, textOf, cancel }) {
  await workspace(main);
  const ordinary = await exercise(main, seed, textOf);
  assert.match(ordinary.indented, /\n\s+- two/);
  await workspace(main);
  const draft = await openDraft();
  const result = await exercise(draft, seed, textOf);
  assert.deepEqual(result, ordinary);
  // Chromium composition through CDP covers preedit and commit; physical IME
  // selection/candidate windows remain platform-specific.
  await seed(draft, "");
  const cdp = await draft.context().newCDPSession(draft);
  try {
    await cdp.send("Input.imeSetComposition", { text: "拼音", selectionStart: 2, selectionEnd: 2 });
    const send = draft.locator(".fce-quick-input-actions .mod-cta");
    assert.ok(await send.isDisabled());
    await draft.keyboard.press("Meta+Enter");
    assert.ok(!draft.isClosed());
    await cdp.send("Input.insertText", { text: "拼音" });
    await draft.waitForFunction(() => !document.querySelector(".fce-quick-input-actions .mod-cta").disabled);
    assert.equal(await textOf(draft), "拼音");
  } finally {
    await cdp.detach();
  }
  await cancel(draft);
  return { ordinary, draft: result, composition: "CDP preedit, guarded Send and commit" };
}

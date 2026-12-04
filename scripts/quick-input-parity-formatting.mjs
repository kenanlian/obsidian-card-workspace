import assert from "node:assert/strict";

async function auditPalette(page, commands) {
  await page.keyboard.press("Meta+Shift+p");
  const prompt = page.locator(".prompt-input:visible");
  await prompt.waitFor();
  // The native SuggestModal updates its displayed results on each input
  // event. Query by name so its unfiltered suggestion limit cannot hide an ID.
  const available = await prompt.evaluate(async (input, commands) => {
    const ids = [];
    for (const [id, name] of commands) {
      const query = name.replace(/^(?:Card Workspace|Table):\s*/, "");
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(done => requestAnimationFrame(done));
      const rows = [...input.ownerDocument.querySelectorAll(".prompt .suggestion-item")];
      if (rows.some(row => {
        const title = row.querySelector(".suggestion-title") ?? row;
        return title.textContent.trim().endsWith(query);
      })) ids.push(id);
    }
    return ids;
  }, commands);
  await prompt.press("Escape");
  await prompt.waitFor({ state: "hidden" });
  return available;
}

// Native table editing pads columns and re-sizes separator dashes on blur.
function tableContents(markdown) {
  return markdown.split("\n").map(line => line.startsWith("|") ? line.split("|").map(cell => cell.trim().replace(/^-{3,}$/, "---")) : line);
}

const position = page => page.evaluate(() => {
  const editor = document.querySelector(".fce-quick-input") ? app.workspace.activeEditor.editor : app.workspace.activeLeaf.view.editor;
  return { anchor: editor.getCursor("anchor"), head: editor.getCursor("head") };
});

export async function runFormattingParity({ main, openDraft, workspace, seed, textOf, cancel, palette, waitFor }) {
  const registry = await main.evaluate(() => Object.entries(app.commands.commands)
    .filter(([id, command]) => id.startsWith("editor:") && (command.editorCallback || command.editorCheckCallback ||
      ["editor:save-file", "editor:focus-left"].includes(id))).map(([id, command]) => [id, command.name]));
  const colors = registry.map(([id]) => id).filter(id => id.startsWith("editor:toggle-highlight-"));
  assert.deepEqual(colors.map(id => id.slice("editor:toggle-highlight-".length)).sort(),
    ["blue", "green", "orange", "purple", "red", "yellow"]);
  const results = {};
  const background = await workspace(main).then(() => textOf(main));
  const table = "Table\n\n| A | B |\n| --- | --- |\n| axis | other |\n\nEnd";
  for (const target of ["ordinary", "draft"]) {
    await workspace(main);
    const sibling = target === "draft" ? await openDraft() : null;
    if (sibling) await seed(sibling, "unchanged sibling");
    const page = sibling ? await openDraft() : main;
    const details = { audit: {}, operations: {} };
    try {
      await seed(page, "sample", true);
      details.audit.text = await auditPalette(page, registry);
      // Apply and remove each color through the real palette, then verify
      // selection ownership and the user's configured direct color hotkey.
      for (const id of colors) {
        await seed(page, "sample", true);
        await palette(main, page, id, "Meta+Shift+p");
        const text = await waitFor(() => textOf(page), s => s !== "sample", id);
        assert.match(text, /^==.+sample==$/u);
        details.operations[id] = { text, selection: await position(page) };
        await palette(main, page, id, "Meta+Shift+p");
        assert.equal(await textOf(page), "sample", "Second palette invocation must remove the color");
      }
      await seed(page, "sample", true);
      await page.keyboard.press("Meta+Alt+h");
      assert.equal(await textOf(page), details.operations["editor:toggle-highlight-blue"].text);
      details.directBlue = { shortcut: "Meta+Alt+h", text: await textOf(page), selection: await position(page) };
      for (const [id, expected] of [["editor:set-heading-4", "#### sample"], ["editor:toggle-blockquote", "> sample"],
        ["editor:toggle-bullet-list", "- sample"], ["editor:toggle-inline-math", "$sample$"]]) {
        await seed(page, "sample", true);
        await palette(main, page, id, "Meta+Shift+p");
        assert.equal(await textOf(page), expected);
        details.operations[id] = { text: expected, selection: await position(page) };
      }
      await seed(page, table);
      const cellFor = text => page.locator(".cm-table-widget td, .table-wrapper td").filter({ hasText: text }).first();
      const cell = cellFor("axis");
      await cell.click();
      details.audit.table = await auditPalette(page, registry);
      let tableText = table;
      for (const [value, id, shortcut] of [["axis", "editor:toggle-highlight-red", "Meta+Shift+p"], ["other", "editor:toggle-highlight-blue", "Meta+Alt+h"]]) {
        await cellFor(value).click();
        await page.keyboard.press("Meta+ArrowLeft");
        await page.keyboard.press("Shift+ArrowRight");
        await page.keyboard.press("Shift+ArrowRight");
        const selected = await page.evaluate(() => getSelection().toString());
        assert.equal(selected, value.slice(0, 2), "Expected a nested cell selection");
        if (id.endsWith("-red")) await palette(main, page, id, shortcut);
        else await page.keyboard.press(shortcut);
        const decorated = details.operations[id].text.replace("sample", selected) + value.slice(2);
        await page.locator(".cm-line").filter({ hasText: /^End$/ }).first().click();
        const result = await waitFor(() => textOf(page), s => s.includes(decorated), "Formatting the nested cell did not modify that selection");
        assert.deepEqual(tableContents(result), tableContents(tableText.replace(value, decorated)), "Only the selected cell substring may change");
        tableText = result;
        details.operations["table-cell-" + id] = { selected, text: result };
        if (sibling) { assert.equal(await textOf(sibling), "unchanged sibling"); assert.equal(await textOf(main), background); }
      }
      await page.locator(".cm-table-widget td, .table-wrapper td").first().click();
      await palette(main, page, "editor:table-row-after", "Meta+Shift+p");
      const changed = await waitFor(() => textOf(page), s => s !== tableText, "Table command must edit the selected table");
      assert.equal(changed.split("\n").length, table.split("\n").length + 1);
      details.operations["editor:table-row-after"] = { text: changed };
      if (sibling) {
        assert.equal(await textOf(sibling), "unchanged sibling");
        assert.equal(await textOf(main), background);
        for (const offered of Object.values(details.audit)) {
          for (const excluded of ["editor:attach-file", "editor:rename-heading", "editor:save-file", "editor:focus-left", "editor:context-menu"]) {
            assert.ok(!offered.includes(excluded), "Draft palette offered an unsafe command: " + excluded);
          }
        }
      }
      results[target] = details;
    } finally {
      if (sibling) { await cancel(page); await cancel(sibling); }
    }
  }
  assert.deepEqual(results.draft.operations, results.ordinary.operations);
  assert.deepEqual(results.draft.directBlue, results.ordinary.directBlue);
  results.ordinaryOnly = {};
  const exclusions = new Set(["editor:attach-file", "editor:rename-heading", "editor:save-file", "editor:focus-left", "editor:context-menu"]);
  for (const state of ["text", "table"]) {
    const missing = results.ordinary.audit[state].filter(id => !results.draft.audit[state].includes(id));
    const unexpected = missing.filter(id => !exclusions.has(id));
    assert.deepEqual(unexpected, [], "Ordinary editing commands missing from draft in " + state);
    results.ordinaryOnly[state] = missing;
  }
  return results;
}

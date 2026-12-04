// Run from the repository root with its locked npm dependencies installed.
// node scripts/run-quick-input-parity-obsidian.mjs --revision HEAD --output "$TMPDIR/parity.json"
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { startHost } from "./quick-input-parity-host.mjs";

const { values } = parseArgs({ options: {
  revision: { type: "string", default: "HEAD" }, output: { type: "string" }, case: { type: "string", multiple: true },
  "obsidian-app": { type: "string" },
} });
const obsidianApp = values["obsidian-app"];
if (obsidianApp) assert.ok(path.isAbsolute(obsidianApp), "Pass the absolute path to an Obsidian.app bundle");
const output = values.output;
assert.ok(output && path.isAbsolute(output) && output.endsWith(".json"), "Pass --output <absolute JSON file>");
await mkdir(path.dirname(output), { recursive: true });
const report = {
  platform: process.platform, architecture: process.arch, scenarios: {}, errors: [],
  limitations: ["PNG paste uses binary ClipboardEvent data and preserves the system clipboard.",
    "Composition uses Chromium CDP preedit/commit. Physical IME candidate windows, mobile devices and other host versions are outside this fixture."],
};
const selected = values.case ?? [];
const checks = [
  ["editor:insert-codeblock", /```/],
  ["editor:insert-footnote", /\[\^/], ["editor:insert-wikilink", /\[\[/],
  ["editor:toggle-bold", /\*\*sample\*\*/], ["card-workspace:insert-task", /- \[ \] sample/],
  ["editor:insert-table", /\|.*\|/],
];
const originalControl = "Control note\n\n$x$\n\nEnd";

async function waitFor(read, test, reason) {
  let last;
  for (let attempt = 0; attempt < 50; attempt++) {
    last = await read();
    if (test(last)) return last;
    await delay(80);
  }
  throw new Error(reason + ": " + JSON.stringify(last));
}

async function workspace(main, empty = false) {
  await main.bringToFront();
  return main.evaluate(async ({ empty, originalControl }) => {
    const leaf = app.workspace.getLeaf(false);
    if (empty) { await leaf.setViewState({ type: "empty", active: true }); return leaf.view.getViewType(); }
    await leaf.openFile(app.vault.getAbstractFileByPath("Control.md"), { active: true, state: { mode: "source", source: false } });
    leaf.view.editor.setValue(originalControl);
    leaf.view.editor.setCursor({ line: 4, ch: 3 });
    leaf.view.editor.focus();
    return leaf.view.getViewType();
  }, { empty, originalControl });
}

// Methods used only for seeding/reading fixtures. All features under test are
// invoked through actual keyboard, pointer, or binary paste DOM events.
async function seed(page, text, select = false) {
  await page.bringToFront();
  await page.locator(".cm-content:visible").first().focus();
  await page.evaluate(({ text, select }) => {
    const ed = document.querySelector(".fce-quick-input") ? app.workspace.activeEditor?.editor : app.workspace.activeLeaf?.view.editor;
    if (ed?.cm.contentDOM.ownerDocument !== document) throw new Error("The active editor does not belong to the focused document");
    ed.setValue(text);
    ed.setSelection(ed.offsetToPos(select ? 0 : text.length), ed.offsetToPos(text.length));
    ed.focus();
  }, { text, select });
}

function textOf(page) {
  return page.evaluate(() => {
    if (!document.querySelector(".fce-quick-input"))
      return app.workspace.activeLeaf?.view.editor?.getValue();
    return app.plugins.plugins["card-workspace"].quickInputManager.sessions.get(window.name)?.draft?.editor.getValue();
  });
}

async function cancel(page) {
  if (page.isClosed()) return;
  const closed = page.waitForEvent("close", { timeout: 5000 });
  await Promise.all([closed, page.locator(".fce-quick-input-cancel").evaluate(button => button.click()).catch(error => { if (!page.isClosed()) throw error; })]);
}

async function palette(main, page, id, shortcut) {
  const name = await main.evaluate(id => app.commands.commands[id]?.name, id);
  assert.ok(name, "Fixture command is missing: " + id);
  await page.keyboard.press(shortcut);
  const input = page.locator(".prompt-input:visible");
  const query = name.replace(/^(?:Card Workspace|Table):\s*/, "");
  await input.fill(query);
  const row = page.locator(".suggestion-item:visible").filter({ hasText: query }).first();
  try { await row.waitFor(); } catch (error) {
    throw new Error("Palette did not list " + id + ": " + await page.locator(".prompt:visible").allTextContents(), { cause: error });
  }
  assert.ok(await input.evaluate(el => el === el.ownerDocument.activeElement), "Palette did not own focus");
  await row.click();
  await input.waitFor({ state: "hidden" });
  return name;
}

async function commands(ctx, target, shortcut = "Meta+p") {
  const { main, openDraft } = ctx;
  assert.equal(await workspace(main, target === "empty"), target === "empty" ? "empty" : "markdown");
  const draft = target !== "ordinary";
  const sibling = draft ? await openDraft() : null;
  if (sibling) await seed(sibling, "untouched sibling");
  let page = main;
  const details = {};
  try {
    for (const [id, expected] of checks) {
      // Previous commands can leave a nested table editor or footnote focus.
      // Start each control at the same top-level editor, with its sibling retained.
      if (draft) {
        if (page !== main) await cancel(page);
        page = await openDraft();
      } else {
        await workspace(main, true);
        await workspace(main);
      }
      await seed(page, "sample", id === "editor:toggle-bold");
      console.log("  ", id);
      const name = await palette(main, page, id, shortcut);
      const result = await waitFor(() => textOf(page), text => expected.test(text), id + " failed");
      if (sibling) {
        assert.equal(await textOf(sibling), "untouched sibling");
        assert.equal(await textOf(main), target === "empty" ? undefined : originalControl);
      }
      const selection = await page.evaluate(() => {
        const editor = document.querySelector(".fce-quick-input") ? app.workspace.activeEditor?.editor : app.workspace.activeLeaf?.view.editor;
        if (editor?.cm.contentDOM.ownerDocument !== document) throw new Error("Command left selection in another document");
        return { anchor: editor.getCursor("anchor"), head: editor.getCursor("head") };
      });
      details[id] = { name, result, selection };
      if (!draft && id === "editor:insert-footnote") {
        // The file-backed command saves and computes metadata before opening
        // a footnote popover. Its delayed domAtPos requires the editor to stay mounted.
        await page.locator(".hover-popover:visible").first().waitFor();
        await page.locator(".workspace-leaf.mod-active .cm-line").first().click();
      }
      if (id === "editor:insert-table") {
        // Wait for the native Live Preview table to mount its cell editor before
        // navigating away; abrupt teardown races CodeMirror's scheduled measure.
        await page.locator(".cm-table-widget:visible, .table-wrapper:visible").first().waitFor();
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        await page.locator(".cm-line:visible").first().click();
      }
      // A wikilink's native suggestion can still be open when the next case starts.
      const suggestions = page.locator(".suggestion-container:visible");
      if (await suggestions.count()) await page.keyboard.press("Escape");
    }
    if (shortcut === "Meta+Shift+p") {
      await seed(page, "remapped direct", true);
      await page.keyboard.press("Meta+Alt+b");
      assert.equal(await textOf(page), "**remapped direct**");
      assert.equal(await textOf(sibling), "untouched sibling");
      details.directBinding = { shortcut: "Meta+Alt+b", result: await textOf(page) };
    }
    return { shortcut, target, details };
  } finally {
    if (draft && page !== main) await cancel(page);
    if (sibling) await cancel(sibling);
  }
}

async function repeatedFootnote(ctx) {
  const { main, openDraft } = ctx;
  const fixture = "Existing[^1]\n\n[^1]: First definition\n\nNew";
  const expected = fixture + "[^2]\n\n[^2]: \n";
  const results = {};
  for (const target of ["ordinary", "draft"]) {
    await workspace(main);
    const page = target === "ordinary" ? main : await openDraft();
    await seed(page, fixture);
    if (page === main) await main.evaluate(async () => {
      const view = app.workspace.activeLeaf.view;
      await view.saveImmediately();
      await app.metadataCache.computeFileMetadataAsync(view.file);
    });
    await palette(main, page, "editor:insert-footnote", "Meta+p");
    results[target] = await waitFor(() => textOf(page), text => text === expected, "Second " + target + " footnote");
    if (page === main) {
      await page.locator(".hover-popover:visible").first().waitFor();
      await page.locator(".workspace-leaf.mod-active .cm-line").first().click();
    } else {
      await cancel(page);
      assert.equal(await textOf(main), originalControl);
    }
  }
  assert.equal(results.draft, results.ordinary);
  return results;
}

async function findReplace(ctx, ordinary, remapped = false) {
  const { main, openDraft } = ctx;
  await workspace(main);
  const sibling = ordinary ? null : await openDraft();
  if (sibling) await seed(sibling, "needle in sibling");
  const page = ordinary ? main : await openDraft();
  const shortcut = remapped ? "Meta+Shift+j" : "Meta+f";
  try {
    await seed(page, "needle xx needle yy needle");
    await page.keyboard.press(shortcut);
    const find = page.locator(".document-search-input input:visible");
    await find.fill("needle");
    const count = page.locator(".document-search-count:visible");
    const initialCount = await waitFor(() => count.innerText(), s => /[1-3]\s*\/\s*3/.test(s), "Find count");
    await find.press("Enter");
    const nextCount = await waitFor(() => count.innerText(), s => s !== initialCount && /\/\s*3/.test(s), "Next result");
    await find.press("Shift+Enter");
    await waitFor(() => count.innerText(), s => s === initialCount, "Previous result");
    if (sibling) assert.equal(await main.locator(".document-search-container:visible").count(), 0);
    await find.press("Escape");
    await find.waitFor({ state: "hidden" });
    assert.equal(page.isClosed(), false);
    await page.locator(".cm-content:visible").first().focus();
    await palette(main, page, "editor:open-search-replace", remapped ? "Meta+Shift+p" : "Meta+p");
    await find.fill("needle");
    const replace = page.locator(".document-replace-input:visible");
    await replace.fill("changed");
    await page.locator(".document-replace-buttons button").first().click();
    assert.equal((await textOf(page)).match(/changed/g)?.length, 1, "Replace current must change one occurrence");
    await page.locator(".document-replace-buttons button").last().click();
    assert.equal(await textOf(page), "changed xx changed yy changed");
    await find.press("Escape");
    await find.waitFor({ state: "hidden" });
    if (sibling) {
      assert.equal(await textOf(sibling), "needle in sibling");
      assert.equal(await textOf(main), originalControl);
    }
    return { shortcut, initialCount, nextCount, replaced: await textOf(page), isolated: !!sibling };
  } finally {
    if (!ordinary) await cancel(page);
    if (sibling) await cancel(sibling);
  }
}

// Two by two RGB pixels, with their own IHDR, IDAT and IEND CRCs.
const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGM4IcKqcYKBgV3uywnFowAb5ASZhfbHQgAAAABJRU5ErkJggg==";

async function paste(page) {
  await page.locator(".cm-content:visible").first().focus();
  await page.evaluate(png => {
    const bytes = Uint8Array.from(atob(png), ch => ch.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "parity.png", { type: "image/png" }));
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, png);
  const embed = await waitFor(() => textOf(page), s => /!\[/.test(s), "No image embed after binary clipboard event");
  const preview = page.locator("img.fce-draft-image-preview, .fce-draft-image-previews img").first();
  await preview.waitFor({ state: "visible" });
  assert.deepEqual(await preview.evaluate(async img => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }), [2, 2]);
  return embed;
}

async function images(ctx) {
  const { main, openDraft, vault } = ctx;
  await workspace(main);
  const sibling = await openDraft();
  await seed(sibling, "image sibling");
  const files = () => main.evaluate(() => app.vault.getFiles().map(f => f.path).sort());
  const before = await files();
  const discarded = await openDraft();
  const discardedText = await paste(discarded);
  assert.deepEqual(await files(), before);
  await cancel(discarded);
  assert.deepEqual(await files(), before);
  const draft = await openDraft();
  await draft.locator(".fce-quick-input-title").fill("Sent with PNG");
  const draftText = await paste(draft);
  assert.deepEqual(await files(), before);
  await Promise.all([draft.waitForEvent("close"), draft.locator("button.mod-cta").click().catch(error => { if (!draft.isClosed()) throw error; })]);
  const after = (await files()).filter(f => !before.includes(f));
  const binary = after.find(file => /\.png$/i.test(file));
  assert.ok(binary?.startsWith("Media/"), "Expected attachment under configured Media folder: " + after.join(", "));
  assert.deepEqual(after.sort(), [binary, "Sent with PNG.md"].sort());
  const note = await readFile(path.join(vault, "Sent with PNG.md"), "utf8");
  const linked = await main.evaluate(note => {
    const link = /!\[\[([^\]|]+)|!\[[^\]]*\]\(([^)]+)\)/.exec(note);
    const raw = link?.[1] ?? link?.[2];
    return raw && app.metadataCache.getFirstLinkpathDest(decodeURI(raw), "Sent with PNG.md")?.path;
  }, note);
  assert.equal(linked, binary);
  assert.deepEqual(await readFile(path.join(vault, binary)), Buffer.from(png, "base64"));
  assert.equal(await textOf(sibling), "image sibling");
  assert.equal(await textOf(main), originalControl);
  await cancel(sibling);
  return { transport: "Real PNG File in ClipboardEvent/DataTransfer in the owning child renderer", discardedText, draftText, after, note, linked, bytes: Buffer.from(png, "base64").length };
}

async function editing(ctx) {
  const { main, openDraft } = ctx;
  await workspace(main);
  const page = await openDraft();
  await seed(page, "");
  await page.keyboard.insertText("中文 draft");
  await page.keyboard.press("Meta+z");
  assert.equal(await textOf(page), "");
  await page.keyboard.press("Meta+Shift+z");
  assert.equal(await textOf(page), "中文 draft");
  await seed(page, "- first");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("second");
  assert.equal(await textOf(page), "- first\n- second");
  await page.keyboard.press("Tab");
  const indented = await textOf(page);
  assert.match(indented, /\n\s+- second/);
  await page.keyboard.press("Shift+Tab");
  assert.equal(await textOf(page), "- first\n- second");
  const title = page.locator(".fce-quick-input-title");
  await title.fill("Preserve title");
  await title.press("Enter");
  assert.ok(await page.locator(".cm-content").evaluate(el => el === el.ownerDocument.activeElement));
  await page.locator(".fce-quick-input-property").click();
  const key = page.locator(".metadata-property-key-input:visible").last();
  await key.fill("fixture");
  await key.press("Enter");
  assert.match(await textOf(page), /fixture:/);
  assert.equal(await title.inputValue(), "Preserve title");
  assert.equal(await textOf(main), originalControl);
  await cancel(page);
  return { undoRedo: true, listContinuation: true, indented, title: true, nativeProperty: true };
}

const scenarios = {
  math: async ctx => (await import("./quick-input-parity-math.mjs")).runMathParity({ ...ctx, output }),
  "ordinary-commands": ctx => commands(ctx, "ordinary"),
  "empty-leaf-commands": ctx => commands(ctx, "empty"),
  "background-note-commands": ctx => commands(ctx, "note"),
  "repeated-footnote": repeatedFootnote,
  "ordinary-find": ctx => findReplace(ctx, true),
  "draft-find": ctx => findReplace(ctx, false),
  images,
  "image-lifecycle": async ctx => (await import("./quick-input-parity-images.mjs")).runImageLifecycle({ ...ctx, paste, seed, textOf, cancel, waitFor, png }),
  "clipboard-transfer": async ctx => (await import("./quick-input-parity-clipboard.mjs")).runClipboardParity({ ...ctx, workspace, paste, seed, textOf, cancel, waitFor, png }),
  "unresolved-attachment": async ctx => (await import("./quick-input-parity-clipboard.mjs")).runUnresolvedAttachment({ ...ctx, workspace, seed, textOf, cancel, waitFor }),
  "remapped-formatting": async ctx => (await import("./quick-input-parity-formatting.mjs")).runFormattingParity({ ...ctx, workspace, seed, textOf, cancel, palette, waitFor }),
  editing,
  "editing-parity": async ctx => (await import("./quick-input-parity-editing.mjs")).runEditingParity({ ...ctx, workspace, seed, textOf, cancel }),
  "remapped-commands": ctx => commands(ctx, "empty", "Meta+Shift+p"),
  "remapped-find": ctx => findReplace(ctx, false, true),
};
for (const name of selected) assert.ok(name in scenarios, "Unknown --case " + name);
// Each comparison starts with a fresh profile. File-backed hover editors,
// modal scopes and OS focus from an earlier scenario must not change its control.
for (const name of selected.length ? selected : Object.keys(scenarios)) {
  let ctx, phase = "host startup";
  const errors = [];
  const markPhase = value => { phase = value; };
  const onWebError = event => {
    const error = event.error(), page = event.page();
    errors.push({ phase, timestamp: new Date().toISOString(), url: page?.url(), location: event.location(),
      window: page && ctx?.draftPages.has(page) ? "draft" : page && page === ctx?.main ? "main" : "host",
      message: error.message, stack: error.stack });
  };
  try {
    ctx = await startHost({ revision: values.revision, remapped: name.startsWith("remapped-"), onWebError, obsidianApp });
    Object.assign(report, { revision: ctx.revision, bundleHash: ctx.bundleHash, runtime: ctx.runtime });
    console.log("Running", name);
    markPhase(name);
    const result = await scenarios[name]({ ...ctx, markPhase });
    report.scenarios[name] = { passed: true, result };
    if (name === "math") report.math = result;
  } catch (error) {
    report.scenarios[name] = { passed: false, failure: String(error.stack || error) };
    console.error(name, error.message);
  } finally {
    markPhase("fixture cleanup");
    if (ctx) {
      try {
        for (const page of ctx.main.context().pages()) {
          if (ctx.draftPages.has(page) && !page.isClosed()) await cancel(page);
        }
      } catch (error) {
        errors.push({ phase, message: error.message, stack: error.stack });
      } finally {
        await ctx.close();
      }
    }
    if (errors.length) report.errors.push({ name, errors });
    await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  }
}
const ordinary = report.scenarios["ordinary-commands"]?.result?.details;
if (ordinary) {
  for (const name of ["empty-leaf-commands", "background-note-commands", "remapped-commands"]) {
    const actual = report.scenarios[name]?.result?.details;
    if (!actual) continue;
    try {
      for (const [id] of checks) {
        if (id !== "editor:insert-footnote") {
          assert.deepEqual(actual[id], ordinary[id], id + " must match the ordinary editor text and selection");
          continue;
        }
        // File-backed Obsidian edits the definition in its floating popover.
        // An unsaved draft owns the same editing position directly in Markdown.
        assert.equal(actual[id].name, ordinary[id].name);
        assert.equal(actual[id].result, ordinary[id].result);
        const lines = actual[id].result.split("\n");
        const index = lines.findIndex(line => /^\[\^\d+\]: /.test(line));
        assert.ok(index >= 0);
        const position = { line: index, ch: lines[index].length };
        assert.deepEqual(actual[id].selection, { anchor: position, head: position });
      }
    } catch (error) {
      report.scenarios[name].passed = false;
      report.scenarios[name].failure = error.message;
    }
  }
}
report.passed = Object.values(report.scenarios).every(item => item.passed) && report.errors.length === 0;
await writeFile(output, JSON.stringify(report, null, 2) + "\n");
console.log(output);
if (!report.passed) process.exitCode = 1;

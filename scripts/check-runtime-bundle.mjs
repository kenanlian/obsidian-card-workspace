import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const source = await readFile(new URL("../main.js", import.meta.url), "utf8");
const hostBundle = await build({ entryPoints: ["scripts/runtime-bundle-host.ts"], bundle: true, write: false, platform: "browser", format: "cjs", logLevel: "silent" });
for (const device of ["phone", "tablet", "desktop"]) {
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://synthetic.invalid", pretendToBeVisual: true, runScripts: "outside-only" });
const win = dom.window, context = dom.getInternalVMContext();
const forbidden = [];
try {
  Object.assign(win, { module: { exports: {} }, process: undefined, Buffer: undefined, electron: undefined,
    indexedDB: undefined, Worker: undefined, OffscreenCanvas: undefined, requestIdleCallback: undefined,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
  vm.runInContext(hostBundle.outputFiles[0].text, context, { filename: "explicit-host-substitutes.js" });
  const host = win.module.exports; host.installDom();
  host.Platform.isDesktopApp = device === "desktop"; host.Platform.isTablet = device === "tablet";
  const facet = { of: value => value };
  const cm = { keymap: facet, Prec: { highest: value => value }, dropCursor: () => ({}), WidgetType: class {},
    EditorView: class { static domEventHandlers(value) { return value; } static decorations = facet; static atomicRanges = facet; static inputHandler = facet; },
    EditorState: class { static transactionFilter = facet; }, StateField: { define: spec => spec },
    ViewPlugin: { fromClass: (value, spec) => ({ value, spec }), define: (value, spec) => ({ value, spec }) },
    Decoration: { none: {}, set: value => value, line: spec => ({ spec, range: from => ({ from }) }), widget: spec => ({ spec }), replace: spec => ({ spec }) },
    Transaction: { remote: {}, addToHistory: {} }, MapMode: { TrackDel: 1 },
    RangeSetBuilder: class { add() {} finish() { return {}; } } };
  win.require = id => {
    if (id === "obsidian") return host;
    if (["@codemirror/state", "@codemirror/view", "@codemirror/language"].includes(id)) return cm;
    forbidden.push(id); throw new Error(`Forbidden native module: ${id}`);
  };
  win.module = { exports: {} };
  vm.runInContext(source, context, { filename: "production-main.js" });
  assert.equal(win.process, undefined); assert.equal(win.Buffer, undefined);
  const Plugin = win.module.exports.default, fixture = host.createApp();
  const plugin = new Plugin(fixture.app, { id: "card-workspace", version: "fixture" }); fixture.bind(plugin);
  plugin.onload(); await plugin.startupPromise; fixture.layoutReady(); await plugin.startupPromise;
  assert(plugin.commands.some(command => command.id === "quick-input"));
  assert.equal(plugin.runtimePlatform.device, device);
  const settings = plugin.tabs[0];
  host.setSettingsApiAvailable(true);
  const definitions = settings.getSettingDefinitions();
  assert.equal(definitions.length, 8);
  assert(definitions.every(page => page.type === "page" && page.items));
  assert(definitions.some(page => page.name === plugin.getUiStrings().noteInput.quickInputHeading));
  const openSetting = definitions.flatMap(page => page.items).flatMap(group => group.items).find(item => item.control?.key === "defaultCardOpenBehavior");
  assert.equal(Object.hasOwn(openSetting.control.options, "new-window"), device === "desktop");
  host.setSettingsApiAvailable(false);
  assert.equal(settings.getSettingDefinitions().length, 0);
  settings.display();
  assert.equal(settings.containerEl.querySelectorAll(".fce-settings-page-link").length, 8);
  settings.containerEl.querySelector(".fce-settings-page-link").click();
  assert.equal(settings.containerEl.querySelectorAll(".fce-settings-page-link").length, 0);
  await new Promise(resolve => win.setTimeout(resolve, 0));
  const preview = settings.containerEl.querySelector(".fce-view-mode-preview");
  assert(preview);
  await settings.setControlValue("viewModeColors.query", "cyan");
  await new Promise(resolve => win.setTimeout(resolve, 0));
  assert.equal(preview.style.getPropertyValue("--fce-mode-query"), "var(--color-cyan)");
  assert.equal(preview.querySelector(".fce-view-mode-switcher").dataset.mode, "query");
  preview.querySelector('[data-mode="tasks"]').click();
  await new Promise(resolve => win.setTimeout(resolve, 0));
  assert.equal(preview.querySelector(".fce-view-mode-switcher").dataset.mode, "tasks");
  settings.hide();
  await plugin.selectFolderByPath("", "panel-picker");
  const view = fixture.leaves[0].view;
  assert.equal(view.panelModel.getState().cards.records.length, 1);
  assert.equal(view.panelModel.getState().cards.records[0].path, "note.md");
  assert(win.document.querySelector(".fce-card"), "Production Svelte card should be mounted");
  const switcher = () => win.document.querySelector('.fce-view-mode-switcher[role="group"]');
  assert.equal(switcher()?.dataset.mode, "cards");
  for (const mode of ["tasks", "query", "cards"]) {
    const current = switcher().dataset.mode;
    const options = win.document.querySelectorAll('.fce-view-mode-option[aria-pressed]');
    assert.equal(options.length, 3);
    assert.equal([...options].find(option => option.getAttribute("aria-pressed") === "true")?.dataset.mode, current);
    [...options].find(option => option.dataset.mode === mode).click();
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(switcher()?.dataset.mode, mode);
    assert.equal(!!win.document.querySelector(".fce-query-editor"), mode === "query");
    if (mode === "query") {
      assert.equal(win.document.querySelector(".fce-card, .fce-task-row, .fce-search-input"), null);
      assert.equal(view.panelModel.getState().cards.records.length, 0);
      const editor = win.document.querySelector(".fce-query-editor");
      assert.equal(view.panelModel.getState().queryEditor.count, 1);
      editor.querySelector(".fce-q-add button").click();
      await new Promise(resolve => win.setTimeout(resolve, 0));
      const tag = editor.querySelector('input[aria-label="Tag"]');
      tag.value = "nonexistent";
      tag.dispatchEvent(new win.Event("input", { bubbles: true }));
      tag.dispatchEvent(new win.FocusEvent("focusout", { bubbles: true }));
      await view.modules.scopeController.waitForIdle();
      await new Promise(resolve => win.setTimeout(resolve, 0));
      assert.equal(view.panelModel.getState().queryEditor.count, 0);
      editor.querySelector('[aria-label="Undo"]').click();
      await view.modules.scopeController.waitForIdle();
      await new Promise(resolve => win.setTimeout(resolve, 0));
      assert.equal(view.panelModel.getState().queryEditor.count, 1);
    }
    if (mode === "cards") assert(win.document.querySelector(".fce-card"), "Leaving query view restores cards");
  }

  if (device !== "desktop") {
    const navigation = win.document.querySelector(".fce-nav-pane");
    view.modules.navLayout.onShellResize(320);
    await view.modules.navLayout.onToggleNavPane();
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(win.document.querySelector(".fce-shell.is-nav-visible .fce-nav-pane"), navigation);
    assert.equal(win.document.querySelectorAll(".fce-mobile-navigation").length, 0);
    await view.selectFolderFromNav("");
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(win.document.querySelectorAll(".fce-mobile-navigation").length, 0);
    assert.equal(win.document.querySelectorAll(".fce-nav-pane").length, 1);
  }
  const menu = new host.Menu(); view.modules.cardMenu.addItems(menu, "note.md");
  assert.equal(menu.items.some(item => item.title === plugin.getUiStrings().view.contextMenu.openInNewWindow), device === "desktop");
  const writes = plugin.writes, leaves = fixture.leaves.length;
  if (device !== "desktop") {
    assert.equal((await plugin.openQuickInput()).outcome, "ok");
    assert.equal((await plugin.openQuickInput()).outcome, "ok");
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(win.document.querySelectorAll(".fce-mobile-quick-input").length, 1);
    const draft = win.document.querySelector(".fce-mobile-draft-source");
    assert(draft, "Missing native editor must retain a source editor");
    assert(win.document.querySelector(".fce-quick-input-title"), "Mobile must use main's template-independent titled draft");
    draft.value = "Mobile merge submission"; draft.dispatchEvent(new win.Event("input", { bubbles: true }));
    const send = win.document.querySelector(".fce-mobile-quick-input button.mod-cta");
    assert.equal(send.disabled, false); send.click(); send.click();
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(fixture.created.length, 1, "Repeated Send must write once through the plugin coordinator");
    assert.equal(fixture.created[0].content, "Mobile merge submission");
    assert.equal(win.document.querySelectorAll(".fce-mobile-quick-input").length, 0);
    for (const previousAction of ["sending", "cancelling"]) {
      assert.equal((await plugin.openQuickInput()).outcome, "ok");
      const reopened = win.document.querySelector(".fce-mobile-quick-input");
      assert(reopened, `Quick input must reopen after ${previousAction}`);
      assert.equal(reopened.querySelector(".fce-mobile-draft-source").value, "");
      reopened.querySelector(".fce-quick-input-cancel").click();
      assert.equal(win.document.querySelectorAll(".fce-mobile-quick-input").length, 0);
    }
    assert.equal(plugin.runtimePlatform.quickInputDesktop().outcome, "unavailable");
  assert.equal((await plugin.openNoteFromCard("note.md", "new-window")).outcome, "unavailable");
  assert.equal((await plugin.runtimePlatform.openWindow()).outcome, "unavailable");
  assert.equal(plugin.runtimePlatform.systemPath("note.md"), null);
  }
  assert.equal(plugin.writes, writes); assert.equal(fixture.leaves.length, leaves);
  // IndexedDB is absent: non-empty search remains blocked while browse is live.
  const service = plugin.getSearchService();
  const result = await service.query({ query: "preview", candidatePaths: ["note.md"] });
  assert.notEqual(result.execution, "indexed-ready");
  if (device === "desktop") {
    // Exercise the actual leaf/runtime/Svelte assembly, beyond model-only UI fixtures.
    view.streams.setSize(1200, 800);
    const first = view.streams.getState().currentStreamId;
    const second = await view.createStream({ scope: { kind: "folder", path: "", includeSubfolders: true } });
    const third = await view.createStream({ scope: { kind: "folder", path: "", includeSubfolders: true } });
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(win.document.querySelectorAll(".fce-stream-panel").length, 3);
    assert.equal(win.document.querySelectorAll(".fce-nav-pane").length, 1);
    assert.equal(win.document.querySelectorAll(".fce-stream-switcher").length, 3, "Each stream's toolbar carries its switcher");
    assert.equal(win.document.querySelectorAll(".fce-stream-workspace-bar, .fce-stream-list").length, 0);
    await settings.setControlValue("viewModeColors.cards", "pink");
    await new Promise(resolve => win.setTimeout(resolve, 0));
    for (const stream of win.document.querySelectorAll(".fce-stream-panel")) {
      const shell = stream.querySelector(".fce-view-mode-switcher").closest(".fce-shell");
      assert.equal(shell.style.getPropertyValue("--fce-mode-cards"), "var(--color-pink)");
      assert.equal(shell.style.getPropertyValue("--fce-mode-query"), "var(--color-cyan)");
    }
    view.modules.search.onQueryChange({ query: "only this stream" });
    view.modules.search.clearDebounce(); await view.modules.search.refreshProjection();
    assert.equal(view.panelModel.getState().cards.records.length, 0, "Blocked query is local to the targeted stream");
    assert.equal(view.streamPanelModel.getState().entries.find(entry => entry.id === first).panelModel.getState().cards.records.length, 1);
    const saved = view.getState();
    await view.setState(saved, { history: false });
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(view.streams.getState().currentStreamId, third);
    assert.equal(view.streams.getState().streams.find(stream => stream.id === third).query, "only this stream");
    view.handleStreamCommand(second, "collapse");
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(win.document.querySelectorAll(".fce-stream-panel").length, 2);
    assert.equal(win.document.querySelectorAll(".fce-stream-spine").length, 1, "A collapsed stream stays reachable as a spine");
    view.streams.select(second); await view.waitForForeground();
    await new Promise(resolve => win.setTimeout(resolve, 0));
    assert.equal(win.document.querySelectorAll(".fce-stream-panel").length, 3);
    console.log("[runtime-bundle] desktop: three independent streams, local blocked query, collapse to spine/reopen and leaf restore passed");
  }
  const oneView = plugin.getRuntimeDiagnostics();
  for (let index = 1; index < 20; index++) fixture.leaves.push(fixture.leaves[0]);
  const multipleViews = plugin.getRuntimeDiagnostics();
  assert.equal(multipleViews.totals.viewCount, 20); assert.equal(multipleViews.views.length, 16); assert.equal(multipleViews.omittedViews, 4);
  assert.equal(multipleViews.totals.previewCacheEntries, oneView.totals.previewCacheEntries * 20);
  fixture.leaves.splice(1);
  await view.onClose(); plugin.onunload(); plugin.unload();
  assert.equal(plugin.runtimeActivity.getDiagnostics().background.waiters, 0);
  assert.deepEqual(forbidden, []);
  console.log(`[runtime-bundle] ${device}: native-free startup, Svelte browse, mobile input, menus, settings and blocked search passed`);
} finally { dom.window.close(); }

}

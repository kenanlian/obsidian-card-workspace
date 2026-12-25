import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mockState, attachChildren, createFolder, createMarkdownFile, createViewWithFile,
  registerFolderCardView, resetFolderCardViewHarness,
} from "../__mocks__/folder-card-view-harness";
import { normalizeSettings, mergeSettings, type PartialPluginSettings } from "../settings";
import { emptyQuery } from "../query";
import type { QueryGroup } from "../query-types";
import { createCardBox } from "./card-boxes";
import { FolderCardView } from "./FolderCardView";
import { createLinksScope } from "./scope";
import { resolveSettingsUpdateIntent } from "./update-intent";

vi.mock("./StreamWorkspacePanel.svelte", () => ({ default: () => ({ teardown() {} }) }));
registerFolderCardView(FolderCardView);
let view: FolderCardView;
beforeEach(resetFolderCardViewHarness);
afterEach(async () => { await view?.onClose(); vi.restoreAllMocks(); });

async function setup() {
  const h = createViewWithFile("A/one.md");
  view = h.view as unknown as FolderCardView;
  const { app, file, plugin } = h;
  const root = createFolder(""), a = createFolder("A"), b = createFolder("B");
  const two = createMarkdownFile("B/two.md"), third = createMarkdownFile("other.md");
  attachChildren(root, [a, b, third]); attachChildren(a, [file]); attachChildren(b, [two]);
  const all = [root, a, b, file, two, third];
  for (const item of [file, two, third]) Object.assign(item, {stat: {ctime:1,mtime:1,size:1}});
  app.vault.getRoot = () => root;
  app.vault.getAbstractFileByPath.mockImplementation((path: string) => all.find(entry => entry.path === path) ?? null);
  app.vault.getAllLoadedFiles = () => all;
  app.vault.getAllFolders = () => [a,b];
  app.vault.getMarkdownFiles = () => [file,two,third];
  app.workspace.requestSaveLayout = vi.fn();
  app.metadataCache.resolvedLinks = {}; app.metadataCache.unresolvedLinks = {};
  app.metadataCache.getFileCache.mockImplementation((f: {path:string}) =>
    ({ frontmatter: {rating: f.path === two.path ? 5 : 2}, tags: [{tag: f.path === two.path ? "#read" : "#other"}] }));
  const box = createCardBox("Read", [], {manualPaths: [file.path]});
  let settings = normalizeSettings({boxes:[box]});
  plugin.getSettings.mockImplementation(() => settings);
  plugin.saveSettings.mockImplementation(async (patch: PartialPluginSettings) => {
    const previous = settings;
    settings = mergeSettings(settings,patch);
    const intent = resolveSettingsUpdateIntent(previous,settings,view.getCardScope());
    if (intent) await view.applyUpdateIntent(intent,"settings-change");
  });
  await view.onOpen();
  view.streams.setSize(1100,800);
  await view.selectFolderFromNav("A");
  await view.modules.arrangementActions.setViewMode("query");
  const state = () => view.panelModel.getState();
  const panel = () => state().queryEditor!;
  const edit = (tree: QueryGroup, section: "browse"|"box" = "browse") =>
    view.modules.queryEditor.handle({action:"edit",section,tree});
  return { ...h, state, panel, edit, box, two, third };
}

const both: QueryGroup = { ...emptyQuery(), operator: "or", children: ["A","B"].map(path => ({
  id: path, kind:"folder", path, operator:"in", includeSubfolders:true,
})) };
const high: QueryGroup = { ...emptyQuery(), children: [
  {id:"rating",kind:"property",key:"rating",operator:"gte",value:4},
] };

describe("query editor integration", () => {
  it("projects folder unions, supports history and leaves query mode on manual switch only", async () => {
    const {panel, state, edit} = await setup();
    expect(panel().count).toBe(1);
    expect(panel().browse.children[0]).toMatchObject({path:"A"});
    expect(state().cards.records).toEqual([]);
    await edit(both);
    expect(panel()).toMatchObject({count:2,canUndo:true});
    await view.modules.queryEditor.handle({action:"undo"});
    expect(panel()).toMatchObject({count:1,canRedo:true});
    await view.modules.queryEditor.handle({action:"redo"});
    expect(panel().count).toBe(2);
    await view.modules.tagActions.addTagToFilter("read");
    expect(panel().browse.children[0]).toMatchObject({operator:"or"});
    expect(panel().count).toBe(1);
    await view.modules.arrangementActions.setViewMode("cards");
    expect(state().cards.records.map(c=>c.path)).toEqual(["B/two.md"]);
    await view.modules.arrangementActions.setViewMode("query");
    await view.selectFolderFromNav("B");
    expect(panel().browse.children).toHaveLength(1);
    expect(panel().browse.children[0]).toMatchObject({path:"B"});
    await edit(emptyQuery());
    expect(panel().count).toBe(3);
  });

  it("distinguishes manual-only boxes, temporary filters, persistent merge and undo", async () => {
    const {panel, edit, box, plugin} = await setup();
    await view.modules.boxActions.enterBoxScope(box.id);
    expect(panel()).toMatchObject({count:1,manualCount:1,total:1});
    await edit(both,"box");
    expect(panel()).toMatchObject({count:2,total:2,saving:"saved",canUndo:true});
    await edit(high);
    expect(panel()).toMatchObject({count:1,total:2});
    expect(plugin.getSettings().boxes[0].query).toEqual(both);
    await view.modules.queryEditor.handle({action:"merge"});
    expect(panel().browse.children).toHaveLength(0);
    expect(panel()).toMatchObject({count:2,total:2,canUndo:true});
    await view.modules.queryEditor.handle({action:"undo"});
    expect(panel().browse).toEqual(high);
    expect(panel().box).toEqual(both);
    await edit(emptyQuery(),"box");
    expect(panel()).toMatchObject({count:0,total:1});
    await edit(emptyQuery());
    expect(panel().count).toBe(1);
  });

  it("links a query editor with a live card preview and keeps all three modes independent", async () => {
    const {edit} = await setup();
    const origin = view.streams.getCurrentStreamId()!;
    const controller = view.modules.queryEditor;
    view.handleStreamCommand(origin,"link");
    await view.waitForForeground();
    await view.modules.arrangementActions.setViewMode("cards");
    await controller.handle({action:"edit",section:"browse",tree:both});
    await vi.waitFor(() => expect(view.panelModel.getState().cards.records).toHaveLength(2));
    await controller.handle({action:"edit",section:"browse",tree:high});
    await vi.waitFor(() => expect(view.panelModel.getState().cards.records.map(c=>c.path)).toEqual(["B/two.md"]));
    expect(view.streams.getStream(origin)?.browse.viewMode).toBe("query");
    await view.modules.arrangementActions.setViewMode("query");
    await edit(emptyQuery());
    expect(view.panelModel.getState().queryEditor?.count).toBe(3);
  });

  it("resets a union when explicitly choosing the root, and keeps query mode", async () => {
    const { panel, edit } = await setup();
    await edit(both);
    await view.selectFolderFromNav("");
    expect(panel().count).toBe(3);
    expect(panel().browse.children).toMatchObject([{kind:"folder",path:""}]);
  });

  it("recomputes file counts on metadata edits without rendering or loading file content", async () => {
    const { app, plugin, panel, edit, state, two } = await setup();
    const ensure = vi.fn();
    const read = vi.spyOn(app.vault, "cachedRead");
    read.mockClear();
    const hydrate = vi.spyOn(view.modules.hydration, "schedulePath");
    plugin.getTaskIndex = vi.fn(() => ({ ensure })) as never;
    await edit(high);
    expect(panel().count).toBe(1);
    app.metadataCache.getFileCache.mockImplementation(() => ({frontmatter: { rating: 2 }}));
    await view.modules.metadataImpact.handleMetadataChange(two.path);
    expect(panel().count).toBe(0);
    expect(state().cards).toMatchObject({streamMode:"query",records:[],taskRecords:[]});
    expect(read).not.toHaveBeenCalled();
    expect(ensure).not.toHaveBeenCalled();
    expect(hydrate).not.toHaveBeenCalled();
  });

  it("preserves the temporary tree until a failed merge has been retried", async () => {
    const { box, edit, panel, plugin } = await setup();
    await view.modules.boxActions.enterBoxScope(box.id);
    await edit(high);
    const original = plugin.saveSettings.getMockImplementation()!;
    const warn = vi.spyOn(console,"warn").mockImplementation(() => {});
    plugin.saveSettings.mockImplementationOnce(async (patch: PartialPluginSettings) => {
      await original(patch);
      throw new Error("offline");
    });
    plugin.flushSettings = vi.fn(async () => {});
    await view.modules.queryEditor.handle({action:"merge"});
    expect(panel()).toMatchObject({saving:"error",browse:high});
    expect(warn).toHaveBeenCalled();
    await view.modules.queryEditor.handle({action:"retry"});
    expect(plugin.flushSettings).toHaveBeenCalledOnce();
    expect(panel()).toMatchObject({saving:"saved",browse:{children:[]},total:2});
    await view.modules.queryEditor.handle({action:"undo"});
    expect(panel()).toMatchObject({browse:high,total:1});
  });

  it("asks for a folder for ambiguous destinations and only inherits definite positive clauses", async () => {
    const { edit, plugin } = await setup();
    await edit({ ...emptyQuery(), children: [
      both, ...high.children,
      {id:"tag",kind:"tag",operator:"has",tag:"work"},
      {id:"status",kind:"property",operator:"eq",key:"status",values:[{kind:"boolean",value:false}]},
      {id:"negative",kind:"group",operator:"not",children:[{id:"no",kind:"tag",operator:"has",tag:"no"}]},
    ]});
    await view.modules.arrangementActions.setViewMode("cards");
    await view.modules.scopeNoteActions.createNote();
    expect(plugin.createNoteInFolder).not.toHaveBeenCalled();
    mockState.folderPickerInstances.at(-1)!.onChoose(createFolder("B"));
    expect(plugin.createNoteInFolder).toHaveBeenCalledWith("B",["work"],{status:false});
  });

  it("keeps links read only and displays its source instead of running the dormant query", async () => {
    const {panel, edit} = await setup();
    await edit(high);
    const controller = view.modules.scopeController;
    await controller.handleScopeSelection(controller.createProgrammaticSelectionRequest(createLinksScope("A/one.md","backlinks"),false));
    expect(panel().links).toEqual({path:"A/one.md",direction:"backlinks"});
    await edit(both);
    expect(panel().browse).toEqual(high);
  });
});

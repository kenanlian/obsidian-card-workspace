import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  mockState,
  resetFolderCardViewHarness,
  createViewWithFile,
  createCardRecord,
  getMenuStructure,
  getTopLevelMenuSignature,
  getDangerMenuTitles,
  registerFolderCardView,
} from "../../__mocks__/folder-card-view-harness";
import {
  decorateCardContextMenu,
  isMenuPosition,
  isMouseEventLike,
} from "./card-context-menu";
import { TestCardStreamRuntime as FolderCardView } from "../../__mocks__/card-stream-runtime-harness";

registerFolderCardView(FolderCardView);

describe("card context menu helpers", () => {
  it("validates mouse and positioned triggers", () => {
    expect(isMouseEventLike({ clientX: 1, clientY: 2 })).toBe(true);
    expect(isMouseEventLike({ clientX: 1 })).toBe(false);
    expect(isMenuPosition({ x: 3, y: 4 })).toBe(true);
    expect(isMenuPosition({ x: 3 })).toBe(false);
  });

  it("decorates the menu surface even without a danger row", () => {
    const add = vi.fn();
    decorateCardContextMenu({
      classList: { add },
      querySelectorAll: () => [],
    }, null);

    expect(add).toHaveBeenCalledWith("fce-card-context-menu");
  });
});

describe("card context menu contract", () => {
  beforeEach(() => {
    resetFolderCardViewHarness();
  });

  it("offers registration for an unregistered file in template storage and routes its click", () => {
    const { view, file, plugin } = createViewWithFile("Templates/Synced.md");
    plugin.getSettings.mockReturnValue({ ...plugin.getSettings(), templateStorageFolder: "Templates" });
    const register = vi.spyOn(view.modules.templateActions, "setAsTemplate").mockImplementation(() => undefined);
    view.modules.cardMenu.open({ notePath: file.path, trigger: "button", position: { x: 12, y: 18 } });
    const item = mockState.menuInstances[0]?.items.find((entry) => entry.title === "Set as template");
    expect(getMenuStructure(mockState.menuInstances[0]!)).toEqual([
      "Open in current window", "Open in new tab", "Open to the right", "Open in new window",
      "separator", "Make a copy", "Move file to...", "separator",
      "Add to collection -> New collection…", "Add to favorites", "Change icon",
      "Background color -> Follow default, separator, Red, Orange, Yellow, Green, Cyan, Blue, Purple, Pink",
      "Copy title", "Copy content", "Copy title & content", "separator",
      "Add/remove tags...", "Add/remove properties...", "separator",
      "Set as template", "separator", "Rename...", "Delete",
    ]);
    expect(item).toBeDefined(); item?.clickHandler?.();
    expect(register).toHaveBeenCalledExactlyOnceWith(file);
    register.mockRestore();
  });

    it("openCardContextMenu shows the shared menu with destination items for contextmenu trigger", () => {
      const { view, file } = createViewWithFile();
      const mouseEvent = { clientX: 12, clientY: 24 } as MouseEvent;

      (view as any).modules.cardMenu.open({
        notePath: file.path,
        trigger: "contextmenu",
        mouseEvent,
      });

      expect(mockState.menuInstances).toHaveLength(1);
      const [menu] = mockState.menuInstances;
      expect(getMenuStructure(menu!)).toEqual([
        "Open in current window",
        "Open in new tab",
        "Open to the right",
        "Open in new window",
        "separator",
        "Make a copy",
        "Move file to...",
        "separator",
        "Add to collection -> New collection…",
        "Add to favorites",
        "Change icon",
        "Background color -> Follow default, separator, Red, Orange, Yellow, Green, Cyan, Blue, Purple, Pink",
        "Copy title",
        "Copy content",
        "Copy title & content",
        "separator",
        "Add/remove tags...",
        "Add/remove properties...",
        "separator",
        "Rename...",
        "Delete",
      ]);
      expect(menu?.showAtMouseEvent).toHaveBeenCalledTimes(1);
      expect(menu?.showAtMouseEvent).toHaveBeenCalledWith(mouseEvent);
      expect(menu?.showAtPosition).not.toHaveBeenCalled();
      expect(menu?.dom.classList.add).toHaveBeenCalledWith("fce-card-context-menu");
      expect(getDangerMenuTitles(menu!)).toEqual(["Delete"]);
    });

  it("desktop markdown cards render the reduced card menu contract exactly", () => {
    const { view, file } = createViewWithFile("notes/desktop-markdown-parity.md", {
      isDesktopApp: true,
      fullPath: "/vault/notes/desktop-markdown-parity.md",
    });

    (view as any).modules.cardMenu.open({
      notePath: file.path,
      trigger: "contextmenu",
      mouseEvent: { clientX: 16, clientY: 24 },
    });

    expect(mockState.menuInstances).toHaveLength(1);
    const [menu] = mockState.menuInstances;
    expect(menu).toBeDefined();
    expect(getTopLevelMenuSignature(menu!)).toEqual([
      { kind: "item", title: "Open in current window", icon: "folder-open" },
      { kind: "item", title: "Open in new tab", icon: "file-plus" },
      { kind: "item", title: "Open to the right", icon: "separator-vertical" },
      { kind: "item", title: "Open in new window", icon: "picture-in-picture-2" },
      { kind: "separator" },
      { kind: "item", title: "Make a copy", icon: "copy" },
      { kind: "item", title: "Move file to...", icon: "folder-input" },
      { kind: "separator" },
      { kind: "item", title: "Add to collection", icon: "box" },
      { kind: "item", title: "Add to favorites", icon: "star" },
      { kind: "item", title: "Change icon", icon: "smile-plus" },
      { kind: "item", title: "Background color", icon: "palette" },
      { kind: "item", title: "Copy title", icon: "clipboard" },
      { kind: "item", title: "Copy content", icon: "clipboard-list" },
      { kind: "item", title: "Copy title & content", icon: "clipboard-plus" },
      { kind: "separator" },
      { kind: "item", title: "Add/remove tags...", icon: "tags" },
      { kind: "item", title: "Add/remove properties...", icon: "list" },
      { kind: "separator" },
      { kind: "item", title: "Rename...", icon: "pencil" },
      { kind: "item", title: "Delete", icon: "trash" },
    ]);
  });

  it("openCardContextMenu aborts and does not render menu on invalid inputs", () => {
    const { view } = createViewWithFile();

    (view as any).modules.cardMenu.open({
      notePath: 123,
      trigger: "contextmenu",
      mouseEvent: { clientX: 12, clientY: 24 },
    });
    (view as any).modules.cardMenu.open({ notePath: "path.md", trigger: "contextmenu", mouseEvent: null });
    (view as any).modules.cardMenu.open({
      notePath: "path.md",
      trigger: "contextmenu",
      mouseEvent: { clientX: 12 },
    });
    (view as any).modules.cardMenu.open({ notePath: "path.md", trigger: "button", position: null });
    (view as any).modules.cardMenu.open({
      notePath: "path.md",
      trigger: "button",
      position: { x: 12 },
    });

    expect(mockState.menuInstances).toHaveLength(0);
  });

  it("routeCardMenuAction opens note for destination actions and preserves remaining file-mutation routes", async () => {
    const { view, file, plugin } = createViewWithFile("notes/context-route.md");
    const makeCopySpy = vi.spyOn((view as any).modules.fileActions, "makeCardFileCopy").mockResolvedValue(undefined);
    const moveSpy = vi.spyOn((view as any).modules.fileActions, "moveCardNote");
    const renameSpy = vi.spyOn((view as any).modules.fileActions, "renameCardFile").mockImplementation(() => undefined);
    const editTagsSpy = vi.spyOn((view as any).modules.tagActions, "editTagsForNote").mockImplementation(() => undefined);
    const editPropertiesSpy = vi.spyOn((view as any).modules.bulkPropertyActions, "editPropertiesForNote").mockImplementation(() => undefined);
    const deleteSpy = vi.spyOn((view as any).modules.fileActions, "deleteCardFile").mockResolvedValue(undefined);
    const copyTitleSpy = vi.spyOn((view as any).modules.fileActions, "copyCardTitle").mockResolvedValue(undefined);
    const copyContentSpy = vi.spyOn((view as any).modules.fileActions, "copyCardContent").mockResolvedValue(undefined);
    const copyTitleAndContentSpy = vi.spyOn((view as any).modules.fileActions, "copyCardTitleAndContent").mockResolvedValue(undefined);

    await (view as any).modules.cardMenu.routeAction("current-area", file.path);
    await (view as any).modules.cardMenu.routeAction("new-tab", file.path);
    await (view as any).modules.cardMenu.routeAction("split-right", file.path);
    await (view as any).modules.cardMenu.routeAction("new-window", file.path);
    await (view as any).modules.cardMenu.routeAction("make-copy", file.path);
    await (view as any).modules.cardMenu.routeAction("move", file.path);
    await (view as any).modules.cardMenu.routeAction("rename", file.path);
    await (view as any).modules.cardMenu.routeAction("edit-tags", file.path);
    await (view as any).modules.cardMenu.routeAction("edit-properties", file.path);
    await (view as any).modules
      .cardMenu.routeAction("delete", file.path);
    await (view as any).modules.cardMenu.routeAction("copy-title", file.path);
    await (view as any).modules.cardMenu.routeAction("copy-content", file.path);
    await (view as any).modules.cardMenu.routeAction("copy-title-and-content", file.path);

    expect(plugin.openNoteFromCard).toHaveBeenNthCalledWith(1, file.path, "current-area");
    expect(plugin.openNoteFromCard).toHaveBeenNthCalledWith(2, file.path, "new-tab");
    expect(plugin.openNoteFromCard).toHaveBeenNthCalledWith(3, file.path, "split-right");
    expect(plugin.openNoteFromCard).toHaveBeenNthCalledWith(4, file.path, "new-window");
    expect(plugin.openNoteFromCard).toHaveBeenCalledTimes(4);
    expect(makeCopySpy).toHaveBeenCalledTimes(1);
    expect(makeCopySpy).toHaveBeenCalledWith(file.path);
    expect(moveSpy).toHaveBeenCalledTimes(1);
    expect(moveSpy).toHaveBeenCalledWith(file.path);
    expect(renameSpy).toHaveBeenCalledTimes(1);
    expect(renameSpy).toHaveBeenCalledWith(file.path);
    expect(editTagsSpy).toHaveBeenCalledExactlyOnceWith(file.path);
    expect(editPropertiesSpy).toHaveBeenCalledExactlyOnceWith(file.path);
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledWith(file.path);
    expect(copyTitleSpy).toHaveBeenCalledTimes(1);
    expect(copyTitleSpy).toHaveBeenCalledWith(file.path);
    expect(copyContentSpy).toHaveBeenCalledTimes(1);
    expect(copyContentSpy).toHaveBeenCalledWith(file.path);
    expect(copyTitleAndContentSpy).toHaveBeenCalledTimes(1);
    expect(copyTitleAndContentSpy).toHaveBeenCalledWith(file.path);
  });

  it("passes a link-card location through every destination action", async () => {
    const { view, file, plugin } = createViewWithFile("notes/link-destination.md");
    const location = { line: 12, identity: "out:heading" };
    vi.spyOn(view, "resolveCardLocation").mockReturnValue(location);
    for (const destination of ["current-area", "new-tab", "split-right", "new-window"] as const) {
      await (view as any).modules.cardMenu.routeAction(destination, file.path);
      expect(plugin.openNoteFromCard).toHaveBeenLastCalledWith(file.path, destination, location);
    }
  });
  it("conditional menu variants keep separators clean after removing optional actions", () => {
    const { view: desktopNonMarkdownView, file: desktopNonMarkdownFile } = createViewWithFile(
      "notes/non-markdown.canvas",
      {
        isDesktopApp: true,
        fullPath: "/vault/notes/non-markdown.canvas",
      },
    );
    const desktopNonMarkdownCard = createCardRecord(desktopNonMarkdownFile, "canvas");
    (desktopNonMarkdownView as any).baseCards = [desktopNonMarkdownCard];
    (desktopNonMarkdownView as any).visibleCards = [desktopNonMarkdownCard];

    (desktopNonMarkdownView as any).modules.cardMenu.open({
      notePath: desktopNonMarkdownFile.path,
      trigger: "contextmenu",
      mouseEvent: { clientX: 2, clientY: 2 },
    });

    expect(mockState.menuInstances).toHaveLength(1);
    const [desktopNonMarkdownMenu] = mockState.menuInstances;
    expect(getTopLevelMenuSignature(desktopNonMarkdownMenu!)).toEqual([
      { kind: "item", title: "Open in current window", icon: "folder-open" },
      { kind: "item", title: "Open in new tab", icon: "file-plus" },
      { kind: "item", title: "Open to the right", icon: "separator-vertical" },
      { kind: "item", title: "Open in new window", icon: "picture-in-picture-2" },
      { kind: "separator" },
      { kind: "item", title: "Make a copy", icon: "copy" },
      { kind: "item", title: "Move file to...", icon: "folder-input" },
      { kind: "separator" },
      { kind: "item", title: "Add to collection", icon: "box" },
      { kind: "item", title: "Add to favorites", icon: "star" },
      { kind: "item", title: "Change icon", icon: "smile-plus" },
      { kind: "item", title: "Background color", icon: "palette" },
      { kind: "separator" },
      { kind: "item", title: "Rename...", icon: "pencil" },
      { kind: "item", title: "Delete", icon: "trash" },
    ]);

    mockState.menuInstances.length = 0;

    const { view: nonDesktopMarkdownView, file: nonDesktopMarkdownFile } = createViewWithFile("notes/non-desktop.md", {
      isDesktopApp: false,
      fullPath: null,
    });

    (nonDesktopMarkdownView as any).modules.cardMenu.open({
      notePath: nonDesktopMarkdownFile.path,
      trigger: "button",
      position: { x: 12, y: 18 },
    });

    expect(mockState.menuInstances).toHaveLength(1);
    const [nonDesktopMarkdownMenu] = mockState.menuInstances;
    expect(getTopLevelMenuSignature(nonDesktopMarkdownMenu!)).toEqual([
      { kind: "item", title: "Open in current window", icon: "folder-open" },
      { kind: "item", title: "Open in new tab", icon: "file-plus" },
      { kind: "item", title: "Open to the right", icon: "separator-vertical" },
      { kind: "separator" },
      { kind: "item", title: "Make a copy", icon: "copy" },
      { kind: "item", title: "Move file to...", icon: "folder-input" },
      { kind: "separator" },
      { kind: "item", title: "Add to collection", icon: "box" },
      { kind: "item", title: "Add to favorites", icon: "star" },
      { kind: "item", title: "Change icon", icon: "smile-plus" },
      { kind: "item", title: "Background color", icon: "palette" },
      { kind: "item", title: "Copy title", icon: "clipboard" },
      { kind: "item", title: "Copy content", icon: "clipboard-list" },
      { kind: "item", title: "Copy title & content", icon: "clipboard-plus" },
      { kind: "separator" },
      { kind: "item", title: "Add/remove tags...", icon: "tags" },
      { kind: "item", title: "Add/remove properties...", icon: "list" },
      { kind: "separator" },
      { kind: "item", title: "Rename...", icon: "pencil" },
      { kind: "item", title: "Delete", icon: "trash" },
      { kind: "separator" },
      { kind: "item", title: "Select cards", icon: "list-checks" },
      { kind: "item", title: "Pin note", icon: "pin" },
    ]);
    expect(nonDesktopMarkdownMenu?.showAtPosition).toHaveBeenCalledWith({ x: 12, y: 18 });
    expect(nonDesktopMarkdownMenu?.showAtMouseEvent).not.toHaveBeenCalled();
    expect(nonDesktopMarkdownMenu?.dom.classList.add).toHaveBeenCalledWith("fce-card-context-menu");
  });

  it("menu destination clicks call plugin.openNoteFromCard with bound this", () => {
    const { view, file, plugin } = createViewWithFile("notes/runtime-binding.md");
    const receiverCalls: Array<{ receiver: unknown; path: string; destination: string }> = [];

    plugin.openNoteFromCard = function(this: unknown, path: string, destination: string): void {
      receiverCalls.push({ receiver: this, path, destination });
    } as unknown as typeof plugin.openNoteFromCard;

    (view as any).modules.cardMenu.open({
      notePath: file.path,
      trigger: "button",
      position: { x: 32, y: 64 },
    });

    const [menu] = mockState.menuInstances;
    expect(menu).toBeDefined();

    const destinationTitles = [
      "Open in current window",
      "Open in new tab",
      "Open to the right",
      "Open in new window",
    ];

    for (const title of destinationTitles) {
      const menuItem = menu?.items.find((item) => item.title === title);
      expect(menuItem?.clickHandler).toBeTypeOf("function");
      menuItem?.clickHandler?.();
    }

    expect(receiverCalls).toEqual([
      { receiver: plugin, path: file.path, destination: "current-area" },
      { receiver: plugin, path: file.path, destination: "new-tab" },
      { receiver: plugin, path: file.path, destination: "split-right" },
      { receiver: plugin, path: file.path, destination: "new-window" },
    ]);
  });
});

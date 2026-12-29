import { DEVICE_PREFERENCE_KEYS } from "./services/device-settings";
import { mount, unmount } from "svelte";
import { VIEW_MODES, type ViewModeColors } from "./view-mode-colors";
import type { DefaultViewMode } from "./settings";
import { TASK_DATE_COLORS, isTaskDateColor, type TaskDateColors } from "./task-view-settings";
import { builtinCategoryIcon, pushRecentIcon, type IconCategory, type IconSpec } from "./icon-config";
import { IconPicker, closeIconPickerForAnchor } from "./icon-picker/IconPicker";
import { renderContentIcon } from "./icon-render";
import { resolveRuntimeOpenBehavior } from "./runtime/capabilities";
import { isCardBackgroundColor } from "./card-background";
import { cardBackgroundStrings } from "./i18n";
import {
  PluginSettingTab, SettingGroup, Notice, requireApiVersion, Setting, type App, type SettingDefinitionItem,
} from "obsidian";
import {
  getCardCornerRadiusOptions,
  getCardStyleOptions,
  getUiDensityOptions,
  getUiFontSizeOptions,
  getDefaultCardOpenBehaviorOptions,
  getDragInsertActionOptions,
  getNewNoteTemplateOptions,
  getUiStrings,
  getSettingTabStrings,
} from "./i18n";
import {
  PREVIEW_LINES_MAX,
  PREVIEW_LINES_MIN,
  SEARCH_PREVIEW_SNIPPET_COUNT_MIN,
  SEARCH_PREVIEW_SNIPPET_COUNT_MAX,
  HOVER_PREVIEW_WIDTH_MIN,
  HOVER_PREVIEW_WIDTH_MAX,
  DEFAULT_HOVER_PREVIEW_WIDTH,
  HOVER_PREVIEW_HEIGHT_MIN,
  HOVER_PREVIEW_HEIGHT_MAX,
  DEFAULT_HOVER_PREVIEW_HEIGHT,
  QUICK_INPUT_WIDTH_MIN,
  QUICK_INPUT_WIDTH_MAX,
  DEFAULT_QUICK_INPUT_WIDTH,
  QUICK_INPUT_HEIGHT_MIN,
  QUICK_INPUT_HEIGHT_MAX,
  DEFAULT_QUICK_INPUT_HEIGHT,
  QUICK_INPUT_TINTS,
  isQuickInputColor,
  isCardCornerRadius,
  isCardStyle,
  isUiDensity,
  isUiFontSize,
  isCardImageMode,
  isCardImageFit,
  isDefaultCardOpenBehavior,
  isDragInsertAction,
  isNewNoteTemplate,
  type PartialPluginSettings,
  type PluginSettings,
} from "./settings";
import { resolveTemplateName, DEFAULT_TEMPLATE_STORAGE_FOLDER, DEFAULT_QUICK_INPUT_VISIBILITY, QUICK_INPUT_DUPLICATE_TITLES, normalizeQuickInputVisibility, type QuickInputDuplicateTitle, type QuickInputVisibility, normalizeQuickInput } from "./note-input";
import { attachFolderInputSuggest } from "./view/folder-input-suggest";
import { onPlainEnter } from "./view/metadata-input-suggest";
import { TemplateStorageError } from "./services/TemplateStorageService";
import type { NoteInputStrings } from "./i18n/noteInput";
import { NavigationVisibilityModal } from "./view/modals/NavigationVisibilityModal";
import { collectNavigationVisibilityPaths } from "./navigation-visibility-inventory";
import { NAVIGATION_SECTION_ORDER } from "./view/navigation-model";
import { normalizeHiddenNavSections } from "./navigation-visibility";
import { captureQuickInputAccelerator } from "./input/QuickInputShortcut";
import type { SettingsPageId } from "./i18n/settingTab";
import type CardWorkspacePlugin from "./main";
import { isFileVisibility } from "./file-visibility";

// These are plugin-owned data shared by both renderers, not newer host APIs.
// The getSettingDefinitions override also checks compatibility with native types.
const devicePreferences = new Set<string>(DEVICE_PREFERENCE_KEYS);

type WorkspaceSettingControl =
  | { type: "dropdown"; key: string; options: Record<string, string> }
  | { type: "toggle"; key: string }
  | { type: "slider"; key: string; min: number; max: number; step: number };
type WorkspaceSettingDefinition = {
  id?: string;
  name: string;
  desc?: string;
  visible?: boolean | (() => boolean);
} & (
  | { control: WorkspaceSettingControl; render?: never }
  | { control?: never; render: (setting: Setting, group: SettingGroup) => void | (() => void) }
);
const ICON_CATEGORY_GROUPS: ReadonlyArray<{ heading: "navigationHeading" | "cardsHeading"; categories: readonly IconCategory[] }> = [
  { heading: "navigationHeading", categories: ["folder", "tag", "property", "property-value", "box", "backlinks", "outgoing", "template"] },
  { heading: "cardsHeading", categories: ["markdown", "base", "canvas", "excalidraw", "image", "pdf", "audio", "video", "file"] },
];
type WorkspaceSettingGroup = {
  type: "group";
  heading?: string;
  items: WorkspaceSettingDefinition[];
};

type WorkspaceSettingsPage = { id: SettingsPageId; name: string; desc: string; groups: WorkspaceSettingGroup[] };

function optionRecord(options: readonly { value: string; label: string }[]): Record<string, string> {
  return Object.fromEntries(options.map((option) => [option.value, option.label]));
}

function declarativeSettingPatch(key: string, value: unknown): PartialPluginSettings | null {
  switch (key) {
    case "fileVisibility":
      return isFileVisibility(value) ? { fileVisibility: value } : null;
    case "defaultCardOpenBehavior":
      return typeof value === "string" && isDefaultCardOpenBehavior(value)
        ? { defaultCardOpenBehavior: value }
        : null;
    case "dragInsertAction":
      return typeof value === "string" && isDragInsertAction(value)
        ? { dragInsertAction: value }
        : null;
    case "newNoteTemplate":
      return typeof value === "string" && isNewNoteTemplate(value)
        ? { newNoteTemplate: value }
        : null;
    case "boxNewNoteFolderPath":
      return typeof value === "string" ? { boxNewNoteFolderPath: value } : null;
    case "cardCornerRadius":
      return typeof value === "string" && isCardCornerRadius(value)
        ? { cardCornerRadius: value }
        : null;
    case "uiFontSize":
      return isUiFontSize(value) ? { uiFontSize: value } : null;
    case "uiDensity":
      return isUiDensity(value) ? { uiDensity: value } : null;
    case "cardBackgroundColor":
      return isCardBackgroundColor(value) ? { cardBackgroundColor: value } : null;
    case "cardStyle":
      return isCardStyle(value) ? { cardStyle: value } : null;
    case "cardImageMode":
      return isCardImageMode(value) ? { cardImageMode: value } : null;
    case "cardImageFit":
      return isCardImageFit(value) ? { cardImageFit: value } : null;
    case "skipLeadingTags":
      return typeof value === "boolean" ? { skipLeadingTags: value } : null;
    case "previewLines":
      return typeof value === "number"
        && Number.isInteger(value)
        && value >= PREVIEW_LINES_MIN
        && value <= PREVIEW_LINES_MAX
        ? { previewLines: value }
        : null;
    case "searchPreviewSnippetCount":
      return typeof value === "number"
        && Number.isInteger(value)
        && value >= SEARCH_PREVIEW_SNIPPET_COUNT_MIN
        && value <= SEARCH_PREVIEW_SNIPPET_COUNT_MAX
        ? { searchPreviewSnippetCount: value }
        : null;
    case "backlinkSnippetCount":
      return value === "all" || value === "1" || value === "2" || value === "3"
        ? { backlinkSnippetCount: value === "all" ? "all" : Number(value) as 1 | 2 | 3 } : null;
    case "hoverPreviewWidth":
      return typeof value === "number" && Number.isInteger(value)
        && value >= HOVER_PREVIEW_WIDTH_MIN && value <= HOVER_PREVIEW_WIDTH_MAX
        ? { hoverPreviewWidth: value } : null;
    case "hoverPreviewHeight":
      return typeof value === "number" && Number.isInteger(value)
        && value >= HOVER_PREVIEW_HEIGHT_MIN && value <= HOVER_PREVIEW_HEIGHT_MAX
        ? { hoverPreviewHeight: value } : null;
    case "quickInputWidth":
      return typeof value === "number" && Number.isInteger(value)
        && value >= QUICK_INPUT_WIDTH_MIN && value <= QUICK_INPUT_WIDTH_MAX
        ? { quickInputWidth: value } : null;
    case "quickInputHeight":
      return typeof value === "number" && Number.isInteger(value)
        && value >= QUICK_INPUT_HEIGHT_MIN && value <= QUICK_INPUT_HEIGHT_MAX
        ? { quickInputHeight: value } : null;
    case "quickInputCornerRadius":
      return typeof value === "string" && isCardCornerRadius(value) ? { quickInputCornerRadius: value } : null;
    case "quickInputColor":
      return isQuickInputColor(value) ? { quickInputColor: value } : null;
    case "showNavItemCounts":
      return typeof value === "boolean" ? { showNavItemCounts: value } : null;
    case "locateLinkCardOnOpen":
      return typeof value === "boolean" ? { locateLinkCardOnOpen: value } : null;
    case "enableHeadingDragInsert":
      return typeof value === "boolean" ? { enableHeadingDragInsert: value } : null;
    case "enhancedTaskEditing":
      return typeof value === "boolean" ? { enhancedTaskEditing: value } : null;
    case "autoCreatedDate":
      return typeof value === "boolean" ? { autoCreatedDate: value } : null;
    case "autoDoneDate":
      return typeof value === "boolean" ? { autoDoneDate: value } : null;
    case "taskDateButtons":
      return value === "compact" || value === "full" ? { taskDateButtons: value } : null;
    case "taskDateButtonStyle":
      return value === "chips" || value === "dots" ? { taskDateButtonStyle: value } : null;
    case "taskDateHideSource":
      return typeof value === "boolean" ? { taskDateHideSource: value } : null;
    case "taskCopyPreserveOriginal":
      return typeof value === "boolean" ? { taskCopyPreserveOriginal: value } : null;
    case "taskCompletedStyle":
      return value === "none" || value === "strikethrough" || value === "muted" ? { taskCompletedStyle: value } : null;
    case "taskCardShowFile":
      return typeof value === "boolean" ? { taskCardShowFile: value } : null;
    default:
      return null;
  }
}

export class CardWorkspaceSettingTab extends PluginSettingTab {
  private plugin: CardWorkspacePlugin;
  private readonly legacyVisibility = new Map<HTMLElement, () => boolean>();
  private readonly rowCleanups = new Set<() => void>();
  private readonly colorPreviews = new Set<(mode: DefaultViewMode, colors: ViewModeColors) => void>();
  private landingScrollTop = 0;
  private definitionSignature = "";
  private readonly legacyDescriptions = new Map<string, Setting>();

  private trackCleanup(cleanup: () => void): () => void {
    let active = true;
    const dispose = () => {
      if (!active) return;
      active = false;
      this.rowCleanups.delete(dispose);
      cleanup();
    };
    this.rowCleanups.add(dispose);
    return dispose;
  }

  private clearPage(): void {
    for (const cleanup of [...this.rowCleanups]) cleanup();
    this.legacyVisibility.clear();
    this.legacyDescriptions.clear();
    this.containerEl.empty();
  }

  constructor(app: App, plugin: CardWorkspacePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /** Native hosts cache definitions at registration, before async settings are ready. */
  refreshSettingDefinitions(): void {
    if (this.settingsSignature() === this.definitionSignature) return;
    if (requireApiVersion("1.13.0")) {
      if (typeof this.update === "function") this.update();
      return;
    }
    if (!this.legacyDescriptions.size) return;
    for (const page of this.getSettingsPages()) {
      for (const group of page.groups) {
        for (const row of group.items) {
          this.legacyDescriptions.get(row.control?.key ?? row.id!)?.setDesc(row.desc ?? "");
        }
      }
    }
  }

  private settingsSignature(options = this.getQuickInputTemplateOptions()): string {
    const settings = this.plugin.getSettings();
    const folder = settings.noteTemplates.find(item => item.id === settings.quickInputTemplateId)?.targetFolderPath;
    return JSON.stringify([options, folder, settings.fileVisibility, settings.previewLines === 0]);
  }

  private getQuickInputTemplateOptions(): Record<string, string> {
    const strings = getUiStrings(this.plugin.getUiLanguage()).noteInput;
    const { noteTemplates, quickInputTemplateId } = this.plugin.getSettings();
    return {
      "": strings.noTemplate,
      ...Object.fromEntries(noteTemplates.map(template => [template.id, resolveTemplateName(template)])),
      ...(quickInputTemplateId && !noteTemplates.some(template => template.id === quickInputTemplateId)
        ? { [quickInputTemplateId]: strings.templateUnavailable } : {}),
    };
  }

  /**
   * Settings live in SettingsStore, so the declarative control binding must not
   * read or write `plugin.settings` / `saveData`.
   */
  getControlValue(key: string): unknown {
    const settings = this.plugin.getSettings();
    if (key.startsWith("viewModeColors.")) return settings.viewModeColors[key.slice("viewModeColors.".length) as DefaultViewMode];
    if (key.startsWith("taskDateColors.")) return settings.taskDateColors[key.slice(15) as keyof TaskDateColors];
    if (key.startsWith("quickInputVisibility.")) return normalizeQuickInputVisibility(settings.quickInputVisibility)[key.slice(21) as keyof QuickInputVisibility];
    const section = this.resolveSectionControl(key);
    if (section) return !settings.hiddenNavSections.includes(section);
    switch (key) {
      case "fileVisibility":
        return settings.fileVisibility;
      case "quickInputTemplateId":
        return settings.quickInputTemplateId ?? "";
      case "quickInputDuplicateTitle":
        return normalizeQuickInput(settings.quickInput).duplicateTitle;
      case "quickInputFolderPath":
        return normalizeQuickInput(settings.quickInput).folderPath;
      case "quickInputInsertPosition":
        return normalizeQuickInput(settings.quickInput).insertPosition;
      case "quickInputWidth":
        return settings.quickInputWidth;
      case "quickInputHeight":
        return settings.quickInputHeight;
      case "quickInputCornerRadius":
        return settings.quickInputCornerRadius;
      case "quickInputColor":
        return settings.quickInputColor;
      case "backlinkSnippetCount":
        return String(settings.backlinkSnippetCount);
      case "defaultCardOpenBehavior":
        return this.plugin.runtimePlatform ? resolveRuntimeOpenBehavior(settings.defaultCardOpenBehavior, this.plugin.runtimePlatform.capabilities) : settings.defaultCardOpenBehavior;
      case "dragInsertAction":
        return settings.dragInsertAction;
      case "enableHeadingDragInsert":
        return settings.enableHeadingDragInsert;
      case "newNoteTemplate":
        return settings.newNoteTemplate;
      case "boxNewNoteFolderPath":
        return settings.boxNewNoteFolderPath;
      case "cardCornerRadius":
        return settings.cardCornerRadius;
      case "uiFontSize":
        return settings.uiFontSize;
      case "uiDensity":
        return settings.uiDensity;
      case "cardBackgroundColor":
        return settings.cardBackgroundColor;
      case "cardStyle":
        return settings.cardStyle;
      case "cardImageMode":
        return settings.cardImageMode;
      case "cardImageFit":
        return settings.cardImageFit;
      case "skipLeadingTags":
        return settings.skipLeadingTags;
      case "previewLines":
        return settings.previewLines;
      case "searchPreviewSnippetCount":
        return settings.searchPreviewSnippetCount;
      case "hoverPreviewWidth":
        return settings.hoverPreviewWidth;
      case "hoverPreviewHeight":
        return settings.hoverPreviewHeight;
      case "showNavItemCounts":
        return settings.showNavItemCounts;
      case "locateLinkCardOnOpen":
        return settings.locateLinkCardOnOpen;
      case "enhancedTaskEditing":
        return settings.enhancedTaskEditing;
      case "autoCreatedDate":
        return settings.autoCreatedDate;
      case "autoDoneDate":
        return settings.autoDoneDate;
      case "taskDateButtons":
        return settings.taskDateButtons;
      case "taskDateButtonStyle":
        return settings.taskDateButtonStyle;
      case "taskDateHideSource":
        return settings.taskDateHideSource;
      case "taskCopyPreserveOriginal":
        return settings.taskCopyPreserveOriginal;
      case "taskCompletedStyle":
        return settings.taskCompletedStyle;
      case "taskCardShowFile":
        return settings.taskCardShowFile;
      default:
        return undefined;
    }
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    await this.saveDeclarativeSetting(key, value);
    if (key === "fileVisibility" || key === "previewLines" || key === "quickInputTemplateId") {
      this.refreshSettingDefinitions();
    }
    if (key === "cardImageMode" || key === "cardStyle" || key === "quickInputDuplicateTitle" || key === "enhancedTaskEditing") {
      if (requireApiVersion("1.13.0")) {
        if (typeof this.refreshDomState === "function") {
          this.refreshDomState();
        }
      }
      this.refreshLegacyVisibility();
    }
  }

  /** Older hosts use the same page inventory with imperative navigation. */
  display(): void {
    this.landingScrollTop = 0;
    this.renderLanding();
  }

  private renderLanding(returnTo?: SettingsPageId): void {
    this.clearPage();
    const group = new SettingGroup(this.containerEl);
    for (const page of this.getSettingsPages()) {
      group.addSetting(setting => {
        setting.setName(page.name).setDesc(page.desc);
        setting.settingEl.addClass("fce-settings-page-link");
        setting.settingEl.tabIndex = 0;
        setting.settingEl.setAttribute("role", "button");
        setting.settingEl.setAttribute("aria-label", page.name);
        const open = () => {
          this.landingScrollTop = this.containerEl.scrollTop;
          this.renderLegacyPage(page.id);
        };
        setting.addExtraButton(button => button.setIcon("chevron-right").setTooltip(page.name).onClick(open));
        const click = (event: MouseEvent) => {
          if ((event.target as HTMLElement).closest("button, input, select, textarea, a, .clickable-icon")) return;
          open();
        };
        const keydown = (event: KeyboardEvent) => {
          if (event.target !== setting.settingEl || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault(); open();
        };
        setting.settingEl.addEventListener("click", click);
        setting.settingEl.addEventListener("keydown", keydown);
        this.trackCleanup(() => {
          setting.settingEl.removeEventListener("click", click);
          setting.settingEl.removeEventListener("keydown", keydown);
        });
        if (returnTo === page.id) setting.settingEl.focus();
      });
    }
    this.containerEl.scrollTop = this.landingScrollTop;
  }

  private renderLegacyPage(id: SettingsPageId): void {
    const page = this.getSettingsPages().find(page => page.id === id);
    if (!page) return;
    this.clearPage();
    new Setting(this.containerEl).setName(page.name).setHeading().addExtraButton(button => {
      const back = getSettingTabStrings(this.plugin.getUiLanguage()).back;
      button.setIcon("chevron-left").setTooltip(back).onClick(() => this.renderLanding(id));
      button.extraSettingsEl.setAttribute("aria-label", back);
    });
    this.renderLegacyGroups(page.groups);
    this.containerEl.scrollTop = 0;
  }

  private renderLegacyGroups(definitions: WorkspaceSettingGroup[]): void {
    for (const definition of definitions) {
      const group = new SettingGroup(this.containerEl);
      if (definition.heading) {
        group.setHeading(definition.heading);
      }
      for (const row of definition.items) {
        group.addSetting((setting) => {
          setting.setName(row.name);
          const key = row.control?.key ?? row.id;
          if (key === "fileVisibility" || key === "previewLines" || key === "quickInputFolderPath") {
            this.legacyDescriptions.set(key, setting);
          }
          if (row.desc) {
            setting.setDesc(row.desc);
          }
          if (row.visible !== undefined) {
            const visible = row.visible;
            this.legacyVisibility.set(setting.settingEl, () => typeof visible === "function" ? visible() : visible);
          }
          if (row.render) { row.render(setting, group); return; }
          const control = row.control;
          const value = this.getControlValue(control.key);
          switch (control.type) {
            case "dropdown":
              setting.addDropdown((dropdown) => {
                for (const [key, label] of Object.entries(control.options)) {
                  dropdown.addOption(key, label);
                }
                dropdown.setValue(String(value)).onChange((next) => this.setControlValue(control.key, next));
              });
              break;
            case "toggle":
              setting.addToggle((toggle) => toggle.setValue(Boolean(value)).onChange((next) => this.setControlValue(control.key, next)));
              break;
            case "slider":
              setting.addSlider((slider) => {
                slider.setLimits(control.min, control.max, control.step).setValue(Number(value));
                // 1.13+ displays the value natively; older hosts need an inline label.
                const valueEl = requireApiVersion("1.13.0") ? null
                  : setting.controlEl.createSpan({ cls: "fce-setting-slider-value", text: String(value) });
                slider.onChange((next) => {
                  valueEl?.setText(String(next));
                  return this.setControlValue(control.key, next);
                });
              });
              break;
          }
        });
      }
    }
    this.refreshLegacyVisibility();
  }

  private refreshLegacyVisibility(): void {
    for (const [element, visible] of this.legacyVisibility) {
      element.style.display = visible() ? "" : "none";
    }
  }

  hide(): void {
    for (const cleanup of [...this.rowCleanups]) cleanup();
    this.legacyVisibility.clear();
    this.legacyDescriptions.clear();
    this.landingScrollTop = 0;
  }

  private renderQuickInputShortcutSetting(setting: Setting, strings: NoteInputStrings): () => void {
    setting.settingEl.addClass("fce-shortcut-setting");
    let draft = this.plugin.getSettings().quickInputGlobalShortcut;
    let input!: HTMLInputElement;
    const capture = (event: KeyboardEvent) => {
      const accelerator = captureQuickInputAccelerator(event);
      if (!accelerator) return;
      event.preventDefault(); event.stopPropagation(); draft = accelerator; input.value = draft;
    };
    setting.addText((text) => {
      input = text.inputEl;
      text.setValue(draft).setPlaceholder("Control+Shift+Q").onChange((value) => { draft = value; });
      input.addEventListener("keydown", capture);
    });
    let disableApply!: (disabled: boolean) => void;
    let disableClear!: (disabled: boolean) => void;
    setting.addButton((apply) => {
      disableApply = (disabled) => { apply.setDisabled(disabled); };
      apply.setButtonText(strings.apply).onClick(() => { void this.plugin.quickInputShortcut.apply(draft); });
    });
    setting.addButton((clear) => {
      disableClear = (disabled) => { clear.setDisabled(disabled); };
      clear.setButtonText(strings.clearShortcut).onClick(() => { draft = ""; input.value = ""; void this.plugin.quickInputShortcut.apply(""); });
    });
    const status = setting.settingEl.createDiv({ cls: "fce-shortcut-status", attr: { role: "status", "aria-live": "polite" } });
    const unsubscribe = this.plugin.quickInputShortcut.subscribe((state) => {
      disableApply(state.pending); disableClear(state.pending); input.disabled = state.pending;
      const errors = { invalid: strings.shortcutInvalid, conflict: strings.shortcutConflict,
        unavailable: strings.desktopUnavailable, "save-failed": strings.shortcutSaveFailed };
      status.textContent = [state.active.length ? strings.shortcutActive(state.active.join(", ")) : strings.shortcutInactive,
        state.error ? errors[state.error] : ""].filter(Boolean).join(" · ");
    });
    return this.trackCleanup(() => { unsubscribe(); input.removeEventListener("keydown", capture); });
  }

  private renderNoteFolderSetting(setting: Setting, key: "quickInputFolderPath" | "boxNewNoteFolderPath"): () => void {
    let dispose = () => {};
    setting.addText((text) => {
      text.setValue(String(this.getControlValue(key)) || "/")
        .setPlaceholder("/")
        .onChange((value) => this.setControlValue(key, value === "/" ? "" : value));
      const suggest = attachFolderInputSuggest(this.app, text.inputEl, (path) => {
        text.setValue(path || "/");
        void this.setControlValue(key, path);
      });
      dispose = this.trackCleanup(() => suggest.dispose());
    });
    return dispose;
  }

  private renderTemplateFolderSetting(setting: Setting, strings: NoteInputStrings): () => void {
    let disposed = false;
    let disposeSuggest = () => {};
    let draft = this.plugin.getSettings().templateStorageFolder ?? DEFAULT_TEMPLATE_STORAGE_FOLDER;
    if (draft === "") draft = "/";
    let pending = false;
    setting.addText((text) => {
      text.setValue(draft).setPlaceholder(DEFAULT_TEMPLATE_STORAGE_FOLDER).onChange((value) => { draft = value; });
      const suggest = attachFolderInputSuggest(this.app, text.inputEl, (path) => { draft = path || "/"; text.setValue(draft); });
      disposeSuggest = () => suggest.dispose();
      setting.addButton((button) => {
        const apply = async () => {
          if (pending || disposed) return;
          pending = true; suggest.close(); text.inputEl.disabled = true;
          button.setDisabled(true).setButtonText(strings.applying);
          try {
            await this.plugin.changeTemplateStorageFolder(draft);
            if (!disposed) { draft = this.plugin.getSettings().templateStorageFolder || "/"; text.setValue(draft); }
          } catch (error) {
            const reason = error instanceof TemplateStorageError
              ? error.code === "invalid-folder" ? strings.invalidTemplateFolder
                : error.code === "missing-template" ? `${strings.templateNotFound} ${error.path}`
                  : `${strings.targetConflict} ${error.path}` : String(error);
            new Notice(strings.saveTemplateFailed(reason));
          } finally { pending = false; if (!disposed) { text.inputEl.disabled = false; button.setDisabled(false).setButtonText(strings.apply); } }
        };
        const submit = () => { void apply(); };
        button.setButtonText(strings.apply).onClick(submit);
        onPlainEnter(text.inputEl, suggest.isOpen, submit);
      });
    });
    return this.trackCleanup(() => { disposed = true; disposeSuggest(); });
  }

  private renderIconSetting(setting: Setting, category: IconCategory): () => void {
    const pickers = new Set<IconPicker>();
    let disposed = false;
    const strings = getUiStrings(this.plugin.getUiLanguage()).icons;
    const fallback = builtinCategoryIcon(category);
    const read = (settings: PluginSettings): IconSpec => settings.iconDefaults?.[category] ?? { kind: "lucide", value: fallback };
    const customized = (settings: PluginSettings): boolean => Boolean(settings.iconDefaults?.[category]);
    const device = this.plugin.runtimePlatform?.device ?? "desktop";
    const save = async (spec: IconSpec | null): Promise<void> => {
      const current = this.plugin.getSettings();
      const next = { ...current.iconDefaults };
      if (spec === null) delete next[category]; else next[category] = spec;
      const pending = this.plugin.saveSettings({ iconDefaults: next, ...(spec ? { recentIcons: pushRecentIcon(current.recentIcons, spec) } : {}) });
      render(); await pending;
      await this.plugin.flushSettings();
    };
    let iconButton: HTMLElement | null = null;
    let resetButton: HTMLElement | null = null;
    const render = (): void => {
      if (disposed) return;
      const settings = this.plugin.getSettings();
      if (iconButton) {
        const spec = read(settings);
        renderContentIcon(iconButton, { spec, fallback });
        if (spec.kind === "none") iconButton.textContent = strings.noIcon;
      }
      resetButton?.toggleClass("fce-is-hidden", !customized(settings));
    };
    setting.addButton(button => {
      iconButton = button.buttonEl;
      button.buttonEl.addClass("fce-icon-setting-button");
      button.buttonEl.setAttribute("aria-label", `${strings.change}: ${strings.categories[category]}`);
      button.onClick(() => {
        if (disposed || closeIconPickerForAnchor(button.buttonEl)) return;
        const picker = new IconPicker({ anchor: button.buttonEl, strings, read, category,
          title: strings.categories[category], subtitle: strings.defaultSubtitle,
          layout: device === "phone" ? "sheet" : "popover", autoFocusSearch: device === "desktop",
          canReset: customized, resetLabel: strings.resetDefault,
          setSkinTone: tone => { this.plugin.saveSettings({ emojiSkinTone: tone }).catch(error => console.warn("Card Workspace: skin tone save failed", error)); },
          isValid: () => !disposed && button.buttonEl.isConnected,
          apply: save,
          retry: () => this.plugin.flushSettings(),
          onClose: () => pickers.delete(picker),
        }, this.plugin.getSettings());
        pickers.add(picker);
      });
    });
    setting.addExtraButton(button => {
      resetButton = button.extraSettingsEl;
      button.extraSettingsEl.addClass("fce-icon-setting-reset");
      button.setIcon("rotate-ccw").setTooltip(strings.resetDefault).onClick(() => {
        save(null).catch(error => { console.warn("Card Workspace: icon save failed", error); new Notice(strings.error); });
      });
    });
    render();
    return this.trackCleanup(() => { disposed = true; pickers.forEach(picker => picker.close(false)); pickers.clear(); });
  }

  private renderViewModePreview(setting: Setting): () => void {
    const target = setting.controlEl;
    let disposed = false;
    let destroy: (() => void) | undefined;
    void import("./view/ViewModePreview.svelte").then(({ default: Preview }) => {
      if (disposed) return;
      const preview = mount(Preview, { target, props: {
        labels: getUiStrings(this.plugin.getUiLanguage()).tasks.view,
        initialColors: this.plugin.getSettings().viewModeColors,
        mobile: (this.plugin.runtimePlatform?.device ?? "desktop") !== "desktop",
      } });
      this.colorPreviews.add(preview.show);
      destroy = () => {
        this.colorPreviews.delete(preview.show);
        void unmount(preview);
      };
    });
    return this.trackCleanup(() => { disposed = true; destroy?.(); });
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    if (!requireApiVersion("1.13.0")) return [];
    return this.getSettingsPages().map(page => ({ type: "page", name: page.name, desc: page.desc,
      items: page.groups.map(group => ({ ...group, items: group.items.map(({ id: _id, ...row }) => row) })) }));
  }

  private getSettingsPages(): WorkspaceSettingsPage[] {
    const language = this.plugin.getUiLanguage();
    const strings = getSettingTabStrings(language);

    const navigationStrings = getUiStrings(language).navigationVisibility;
    const inputStrings = getUiStrings(language).noteInput;
    const templateOptions = this.getQuickInputTemplateOptions();
    this.definitionSignature = this.settingsSignature(templateOptions);
    const settings = this.plugin.getSettings();
    const desktop = (this.plugin.runtimePlatform?.device ?? "desktop") === "desktop";
    const templateFolder = settings.noteTemplates.find(item => item.id === settings.quickInputTemplateId)?.targetFolderPath;
    const taskEditingEnabled = () => this.plugin.getSettings().enhancedTaskEditing;
    const groups: WorkspaceSettingGroup[] = [
      {
        type: "group",
        heading: strings.behaviorHeading,
        items: [
          { name: strings.fileVisibilityName, desc: strings.fileVisibilityDesc[settings.fileVisibility],
            control: { type: "dropdown", key: "fileVisibility", options: strings.fileVisibilityOptions } },
          {
            name: strings.defaultCardOpenBehaviorName,
            desc: strings.defaultCardOpenBehaviorDesc,
            control: {
              type: "dropdown",
              key: "defaultCardOpenBehavior",
              options: optionRecord(getDefaultCardOpenBehaviorOptions(language).filter((option) => option.value !== "new-window" || this.plugin.runtimePlatform?.capabilities.newWindow !== false)),
            },
          },
          {
            name: strings.locateLinkCardOnOpenName,
            desc: strings.locateLinkCardOnOpenDesc,
            control: { type: "toggle", key: "locateLinkCardOnOpen" },
          },
          {
            name: strings.dragInsertActionName,
            desc: strings.dragInsertActionDesc,
            control: {
              type: "dropdown",
              key: "dragInsertAction",
              options: optionRecord(getDragInsertActionOptions(language)),
            },
          },
          {
            name: desktop ? strings.enableHeadingDragInsertName : strings.mobileHeadingName,
            desc: desktop ? strings.enableHeadingDragInsertDesc : strings.mobileHeadingDesc,
            control: { type: "toggle", key: "enableHeadingDragInsert" },
          },
          {
            name: strings.newNoteTemplateName,
            desc: strings.newNoteTemplateDesc,
            control: {
              type: "dropdown",
              key: "newNoteTemplate",
              options: optionRecord(getNewNoteTemplateOptions(language)),
            },
          },
          {
            id: "boxNewNoteFolderPath", name: strings.boxNewNoteFolderName,
            desc: strings.boxNewNoteFolderDesc,
            render: (setting) => this.renderNoteFolderSetting(setting, "boxNewNoteFolderPath"),
          },
        ],
      },
      {
        type: "group",
        heading: strings.appearanceHeading,
        items: [
          {
            name: strings.uiFontSizeName,
            desc: strings.uiFontSizeDesc,
            control: { type: "dropdown", key: "uiFontSize", options: optionRecord(getUiFontSizeOptions(language)) },
          },
          {
            name: strings.uiDensityName,
            desc: strings.uiDensityDesc,
            control: { type: "dropdown", key: "uiDensity", options: optionRecord(getUiDensityOptions(language)) },
          },
          {
            name: strings.cardStyleName,
            desc: strings.cardStyleDesc,
            control: { type: "dropdown", key: "cardStyle", options: optionRecord(getCardStyleOptions(language)) },
          },
          {
            name: strings.cardCornerRadiusName,
            desc: strings.cardCornerRadiusDesc,
            visible: () => this.plugin.getSettings().cardStyle !== "list",
            control: {
              type: "dropdown",
              key: "cardCornerRadius",
              options: optionRecord(getCardCornerRadiusOptions(language)),
            },
          },
          {
            name: strings.previewLinesName,
            desc: settings.previewLines === 0 ? strings.zeroPreview : strings.previewLinesDesc(PREVIEW_LINES_MIN, PREVIEW_LINES_MAX),
            control: {
              type: "slider",
              key: "previewLines",
              min: PREVIEW_LINES_MIN,
              max: PREVIEW_LINES_MAX,
              step: 1,
            },
          },
          {
            name: strings.skipLeadingTagsName,
            desc: strings.skipLeadingTagsDesc,
            control: { type: "toggle", key: "skipLeadingTags" },
          },
          {
            name: strings.backlinkSnippetCountName,
            desc: strings.backlinkSnippetCountDesc,
            control: { type: "dropdown", key: "backlinkSnippetCount", options: { "1": "1", "2": "2", "3": "3", all: strings.allReferenceSnippets } },
          },
          {
            name: strings.searchPreviewSnippetCountName,
            desc: strings.searchPreviewSnippetCountDesc,
            control: {
              type: "slider",
              key: "searchPreviewSnippetCount",
              min: SEARCH_PREVIEW_SNIPPET_COUNT_MIN,
              max: SEARCH_PREVIEW_SNIPPET_COUNT_MAX,
              step: 1,
            },
          },
          {
            name: strings.cardImageModeName,
            desc: strings.cardImageModeDesc,
            control: {
              type: "dropdown",
              key: "cardImageMode",
              options: {
                off: strings.imageOff,
                right: strings.imageRight,
                inline: strings.imageInline,
              },
            },
          },
          {
            name: strings.cardImageFitName,
            desc: strings.cardImageFitDesc,
            visible: () => this.plugin.getSettings().cardImageMode !== "off",
            control: {
              type: "dropdown",
              key: "cardImageFit",
              options: { contain: strings.imageContain, cover: strings.imageCover },
            },
          },
          {
            name: strings.showNavItemCountsName,
            desc: strings.showNavItemCountsDesc,
            control: { type: "toggle", key: "showNavItemCounts" },
          },
          {
            name: strings.hoverPreviewWidthName,
            desc: strings.hoverPreviewDimensionDesc(HOVER_PREVIEW_WIDTH_MIN, HOVER_PREVIEW_WIDTH_MAX, DEFAULT_HOVER_PREVIEW_WIDTH),
            control: { type: "slider", key: "hoverPreviewWidth", min: HOVER_PREVIEW_WIDTH_MIN, max: HOVER_PREVIEW_WIDTH_MAX, step: 10 },
          },
          {
            name: strings.hoverPreviewHeightName,
            desc: strings.hoverPreviewDimensionDesc(HOVER_PREVIEW_HEIGHT_MIN, HOVER_PREVIEW_HEIGHT_MAX, DEFAULT_HOVER_PREVIEW_HEIGHT),
            control: { type: "slider", key: "hoverPreviewHeight", min: HOVER_PREVIEW_HEIGHT_MIN, max: HOVER_PREVIEW_HEIGHT_MAX, step: 10 },
          },
          {
            name: cardBackgroundStrings(language).defaultName,
            desc: cardBackgroundStrings(language).defaultDesc,
            control: { type: "dropdown", key: "cardBackgroundColor", options: { theme: cardBackgroundStrings(language).theme, ...cardBackgroundStrings(language).colors } },
          },
        ],
      },
      {
        type: "group",
        heading: navigationStrings.heading,
        items: [
          ...NAVIGATION_SECTION_ORDER.map((section, index): WorkspaceSettingDefinition => ({
            name: navigationStrings.sections[section],
            desc: index === 0 ? navigationStrings.description : "",
            control: { type: "toggle", key: `navSection:${section}` },
          })),
          ...(["folders", "tags", "tagSources"] as const).map((kind): WorkspaceSettingDefinition => ({
            id: kind === "tagSources" ? "ignoredTagSourceFolders" : kind === "folders" ? "hiddenFolderPaths" : "hiddenTagPaths",
            name: kind === "tagSources" ? navigationStrings.manageSources : kind === "folders" ? navigationStrings.manageFolders : navigationStrings.manageTags,
            desc: kind === "tagSources" ? navigationStrings.sourceDescription : navigationStrings.description,
            render: (setting) => {
              setting.addButton((button) => button.setButtonText(navigationStrings.manage).onClick(() => {
                new NavigationVisibilityModal(this.app, {
                  kind, strings: getUiStrings(language),
                  collectPaths: () => collectNavigationVisibilityPaths(this.app, kind === "tags" ? "tags" : "folders"),
                  getSettings: () => this.plugin.getSettings(),
                  saveSettings: (patch) => this.plugin.saveSettings(patch),
                  flushSettings: () => this.plugin.flushSettings(),
                }).open();
              }));
            },
          })),
        ],
      },
      {
        type: "group",
        heading: inputStrings.quickInputHeading,
        items: [
          { name: inputStrings.quickInputTemplateName, desc: inputStrings.quickInputTemplateDesc,
            control: { type: "dropdown", key: "quickInputTemplateId", options: templateOptions } },
          { id: "quickInputFolderPath", name: inputStrings.quickInputFolderName, desc: templateFolder == null ? inputStrings.quickInputFolderDesc
              : strings.templateDestination(templateFolder || "/") + " · " + inputStrings.quickInputFolderDesc,
            render: (setting) => this.renderNoteFolderSetting(setting, "quickInputFolderPath") },
          { name: inputStrings.quickInputDuplicateTitleName, desc: inputStrings.quickInputDuplicateTitleDesc,
            control: { type: "dropdown", key: "quickInputDuplicateTitle", options: inputStrings.duplicateTitleOptions } },
          { name: inputStrings.quickInputPositionName, desc: inputStrings.quickInputPositionDesc,
            visible: () => normalizeQuickInput(this.plugin.getSettings().quickInput).duplicateTitle !== "number",
            control: { type: "dropdown", key: "quickInputInsertPosition", options: { start: inputStrings.insertBodyStart, end: inputStrings.insertEnd } } },
          { name: inputStrings.quickInputWidthName,
            desc: inputStrings.quickInputDimensionDesc(QUICK_INPUT_WIDTH_MIN, QUICK_INPUT_WIDTH_MAX, DEFAULT_QUICK_INPUT_WIDTH),
            control: { type: "slider", key: "quickInputWidth", min: QUICK_INPUT_WIDTH_MIN, max: QUICK_INPUT_WIDTH_MAX, step: 10 } },
          { name: inputStrings.quickInputHeightName,
            desc: inputStrings.quickInputDimensionDesc(QUICK_INPUT_HEIGHT_MIN, QUICK_INPUT_HEIGHT_MAX, DEFAULT_QUICK_INPUT_HEIGHT),
            control: { type: "slider", key: "quickInputHeight", min: QUICK_INPUT_HEIGHT_MIN, max: QUICK_INPUT_HEIGHT_MAX, step: 10 } },
          { name: inputStrings.quickInputColorName, desc: inputStrings.quickInputColorDesc,
            control: { type: "dropdown", key: "quickInputColor", options: {
              random: inputStrings.colorRandom, accent: inputStrings.colorAccent,
              primary: inputStrings.colorPrimary, secondary: inputStrings.colorSecondary,
              ...Object.fromEntries(QUICK_INPUT_TINTS.map((tint) => [tint, inputStrings.colorNames[tint]])),
            } } },
          { name: inputStrings.quickInputCornerRadiusName, desc: inputStrings.quickInputCornerRadiusDesc,
            control: { type: "dropdown", key: "quickInputCornerRadius", options: optionRecord(getCardCornerRadiusOptions(language)) } },
          ...Object.keys(DEFAULT_QUICK_INPUT_VISIBILITY).map((key, index): WorkspaceSettingDefinition => ({
            name: inputStrings.visibilityNames[key as keyof QuickInputVisibility],
            desc: index === 0 ? inputStrings.visibilityDesc : "",
            control: { type: "toggle", key: `quickInputVisibility.${key}` },
          })),
          { id: "quickInputGlobalShortcut", name: inputStrings.globalShortcutName, desc: inputStrings.globalShortcutDesc,
            render: (setting) => this.renderQuickInputShortcutSetting(setting, inputStrings) },
        ],
      },
      {
        type: "group",
        heading: strings.groups.tasks,
        items: [
          { name: strings.enhancedTaskEditingName, desc: strings.enhancedTaskEditingDesc,
            control: { type: "toggle", key: "enhancedTaskEditing" } },
          { name: strings.autoCreatedDateName, desc: strings.autoCreatedDateDesc,
            control: { type: "toggle", key: "autoCreatedDate" } },
          { name: strings.autoDoneDateName, desc: strings.autoDoneDateDesc,
            control: { type: "toggle", key: "autoDoneDate" } },
          { name: strings.taskDateButtonsName, desc: strings.taskDateButtonsDesc,
            visible: taskEditingEnabled,
            control: { type: "dropdown", key: "taskDateButtons", options: strings.taskDateButtonsOptions } },
          { name: strings.taskDateButtonStyleName, desc: strings.taskDateButtonStyleDesc,
            visible: taskEditingEnabled,
            control: { type: "dropdown", key: "taskDateButtonStyle", options: strings.taskDateButtonStyleOptions } },
          { name: strings.taskDateHideSourceName, desc: strings.taskDateHideSourceDesc,
            visible: taskEditingEnabled,
            control: { type: "toggle", key: "taskDateHideSource" } },
          { name: getUiStrings(language).tasks.tools.original, desc: getUiStrings(language).tasks.tools.originalDesc,
            control: { type: "toggle", key: "taskCopyPreserveOriginal" } },
          { name: strings.taskCompletedStyleName, desc: strings.taskCompletedStyleDesc,
            control: { type: "dropdown", key: "taskCompletedStyle", options: strings.taskCompletedStyles } },
          { name: strings.taskCardShowFileName, desc: strings.taskCardShowFileDesc,
            control: { type: "toggle", key: "taskCardShowFile" } },
        ],
      },
      {
        type: "group", heading: inputStrings.templates,
        items: [{ id: "templateStorageFolder", name: inputStrings.templateStorageFolder, desc: inputStrings.templateStorageFolderDesc,
          render: (setting) => this.renderTemplateFolderSetting(setting, inputStrings) }],
      },
      ...ICON_CATEGORY_GROUPS.map(({ heading, categories }, groupIndex): WorkspaceSettingGroup => ({ type: "group", heading: getUiStrings(language).icons[heading],
        items: categories.map((category, index) => ({ id: `iconDefaults.${category}`, name: getUiStrings(language).icons.categories[category],
          desc: groupIndex === 0 && index === 0 ? getUiStrings(language).icons.description : "",
          render: (setting: Setting) => this.renderIconSetting(setting, category) })) })),
    ];
    const colorOptions = Object.fromEntries(TASK_DATE_COLORS.map(color => [color, inputStrings.colorNames[color]]));
    const views = getUiStrings(language).tasks.view;
    const viewColors: WorkspaceSettingGroup = {
      type: "group", heading: strings.groups.viewColors,
      items: [
        { id: "viewModePreview", name: strings.viewModePreview, desc: strings.viewModePreviewDesc,
          render: setting => this.renderViewModePreview(setting) },
        ...VIEW_MODES.map(mode => ({
          name: mode === "tasks" ? views.toggle : views[mode],
          control: { type: "dropdown" as const, key: `viewModeColors.${mode}`, options: colorOptions },
        })),
      ],
    };
    groups.push({ type: "group", heading: strings.groups.taskColors, items:
      (["created", "done", "due", "overdue"] as const).map(kind => ({ name: strings.taskColorNames[kind], desc: kind === "created" ? strings.taskColorsDesc : "",
        control: { type: "dropdown" as const, key: `taskDateColors.${kind}`, options: colorOptions } })) });
    const rows = new Map(groups.flatMap(group => group.items).map(row => [row.control?.key ?? row.id!, row]));
    const headings = strings.groups;
    const group = (heading: string, ids: string[]): WorkspaceSettingGroup => ({ type: "group", heading,
      items: ids.map(id => {
        const row = rows.get(id)!;
        return devicePreferences.has(id)
          ? { ...row, desc: [strings.deviceOnly, row.desc].filter(Boolean).join(" · ") }
          : row;
      }) });
    const page = (id: SettingsPageId, groups: WorkspaceSettingGroup[]): WorkspaceSettingsPage => ({ id, ...strings.pages[id], groups });
    const pages = [
      page("appearance", [group(headings.text, ["uiFontSize", "uiDensity"]), viewColors, group(headings.style, ["cardStyle", "cardCornerRadius", "cardBackgroundColor"])]),
      page("cards-preview", [
        group(headings.content, ["fileVisibility", "previewLines", "skipLeadingTags"]),
        group(headings.images, ["cardImageMode", "cardImageFit"]),
        group(headings.references, ["backlinkSnippetCount", "searchPreviewSnippetCount"]),
        group(headings.hover, ["hoverPreviewWidth", "hoverPreviewHeight"]),
      ]),
      page("navigation", [
        group(`${headings.sections} · ${strings.deviceOnly}`, NAVIGATION_SECTION_ORDER.map(section => `navSection:${section}`)),
        group(headings.entries, ["showNavItemCounts", "hiddenFolderPaths", "hiddenTagPaths", "ignoredTagSourceFolders"]),
      ]),
      page("default-icons", groups.filter(group => group.items.some(row => row.id?.startsWith("iconDefaults.")))),
      page("opening-dragging", [group(headings.opening, ["defaultCardOpenBehavior", "locateLinkCardOnOpen"]), group(headings.dragging, ["dragInsertAction", "enableHeadingDragInsert"])]),
      page("notes-templates", [group(headings.newNotes, ["newNoteTemplate", "boxNewNoteFolderPath"]), group(headings.templateFiles, ["templateStorageFolder"])]),
      page("quick-input", [
        group(headings.saving, ["quickInputTemplateId", "quickInputFolderPath"]),
        group(headings.duplicates, ["quickInputDuplicateTitle", "quickInputInsertPosition"]),
        group(headings.fields, Object.keys(DEFAULT_QUICK_INPUT_VISIBILITY).map(key => `quickInputVisibility.${key}`)),
        group(headings.window, ["quickInputWidth", "quickInputHeight", "quickInputColor", "quickInputCornerRadius"]),
        group(headings.shortcut, ["quickInputGlobalShortcut"]),
      ]),
      page("tasks", [
        group(headings.taskDisplay, ["taskCompletedStyle", "taskCardShowFile"]),
        group(headings.automatic, ["autoCreatedDate", "autoDoneDate"]),
        group(headings.tasks, ["enhancedTaskEditing", "taskDateButtons", "taskDateButtonStyle", "taskDateHideSource"]),
        group(headings.taskColors, ["created", "done", "due", "overdue"].map(kind => `taskDateColors.${kind}`)),
        group(headings.copy, ["taskCopyPreserveOriginal"]),
      ]),
    ];
    if (!desktop) {
      for (const page of pages) {
        if (page.id === "cards-preview") page.desc = strings.mobileCardsDesc;
        if (page.id === "quick-input") page.desc = strings.mobileInputDesc;
      }
    }
    const desktopOnly = new Set(["quickInputGlobalShortcut", "quickInputWidth", "quickInputHeight", "quickInputColor", "dragInsertAction", "hoverPreviewWidth", "hoverPreviewHeight"]);
    return pages.filter(page => page.id !== "quick-input" || this.plugin.runtimePlatform?.capabilities.quickInput !== false)
      .map(page => ({ ...page, groups: page.groups.map(group => ({ ...group,
        items: group.items.filter(row => desktop || !desktopOnly.has(row.control?.key ?? row.id!)),
      })).filter(group => group.items.length > 0) }));
  }

  private resolveSectionControl(key: string) {
    return NAVIGATION_SECTION_ORDER.find((section) => key === `navSection:${section}`);
  }

  private async saveDeclarativeSetting(key: string, value: unknown): Promise<void> {
    if (key.startsWith("viewModeColors.")) {
      const mode = VIEW_MODES.find(mode => key === `viewModeColors.${mode}`);
      if (!mode || !isTaskDateColor(value)) return;
      const viewModeColors = { ...this.plugin.getSettings().viewModeColors, [mode]: value };
      const pending = this.plugin.saveSettings({ viewModeColors });
      for (const show of this.colorPreviews) show(mode, viewModeColors);
      await pending;
      return;
    }
    if (key.startsWith("taskDateColors.")) {
      const kind = key.slice(15);
      if (["created", "done", "due", "overdue"].includes(kind) && isTaskDateColor(value)) {
        await this.plugin.saveSettings({ taskDateColors: { ...this.plugin.getSettings().taskDateColors, [kind]: value } });
      }
      return;
    }
    if (key.startsWith("quickInputVisibility.") && typeof value === "boolean") {
      const field = key.slice(21);
      if (Object.prototype.hasOwnProperty.call(DEFAULT_QUICK_INPUT_VISIBILITY, field)) await this.plugin.saveSettings({
        quickInputVisibility: { ...normalizeQuickInputVisibility(this.plugin.getSettings().quickInputVisibility), [field]: value },
      });
      return;
    }
    if (key === "quickInputTemplateId") {
      if (typeof value !== "string" || (value && !this.plugin.getSettings().noteTemplates.some(template => template.id === value))) return;
      await this.plugin.saveSettings({ quickInputTemplateId: value || null });
      return;
    }
    if (key === "quickInputDuplicateTitle" || key === "quickInputFolderPath" || key === "quickInputInsertPosition") {
      if (typeof value !== "string") return;
      if (key === "quickInputInsertPosition" && value !== "start" && value !== "end") return;
      if (key === "quickInputDuplicateTitle" && !QUICK_INPUT_DUPLICATE_TITLES.includes(value as QuickInputDuplicateTitle)) return;
      const config = normalizeQuickInput(this.plugin.getSettings().quickInput);
      if (key === "quickInputDuplicateTitle") config.duplicateTitle = value as QuickInputDuplicateTitle;
      if (key === "quickInputFolderPath") config.folderPath = value;
      if (key === "quickInputInsertPosition") config.insertPosition = value as "start" | "end";
      await this.plugin.saveSettings({ quickInput: config });
      return;
    }
    const section = this.resolveSectionControl(key);
    const patch = section && typeof value === "boolean"
      ? { hiddenNavSections: value ? this.plugin.getSettings().hiddenNavSections.filter((id) => id !== section)
        : normalizeHiddenNavSections([...this.plugin.getSettings().hiddenNavSections, section]) }
      : declarativeSettingPatch(key, value);
    if (patch === null) {
      return;
    }
    await this.plugin.saveSettings(patch);
  }
}

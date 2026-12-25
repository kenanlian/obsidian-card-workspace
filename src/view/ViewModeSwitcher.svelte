<script lang="ts">
  import { Menu, setIcon } from "obsidian";
  import { onDestroy, tick } from "svelte";
  import type { DefaultViewMode } from "../settings";
  import type { UiStrings } from "../i18n";

  let { mode, labels, mobile, onViewModeChange }: {
    mode: DefaultViewMode;
    labels: UiStrings["tasks"]["view"];
    mobile: boolean;
    onViewModeChange?: (payload: { mode: DefaultViewMode }) => void;
  } = $props();

  const modes: DefaultViewMode[] = ["cards", "tasks", "query"];
  const names = $derived({ cards: labels.cards, tasks: labels.toggle, query: labels.query });
  // Keep the hit areas stationary while the badges move inside them.
  const slot = $derived(mobile ? 44 : 20);
  const insetX = 4;
  const insetY = $derived(mobile ? 4 : 2);
  const menuId = $props.id();
  let trigger: HTMLButtonElement;
  let popup: HTMLDivElement | undefined = $state.raw();
  let position = $state<{ x: number; y: number } | null>(null);
  let fallback: Menu | null = null;
  let pendingTimer: (() => void) | undefined;
  let hoveringTrigger = false;
  let blocked = false;
  let openedByHover = false;

  function cancelTimer() {
    pendingTimer?.();
    pendingTimer = undefined;
  }

  function schedule(run: () => void, delay: number) {
    const win = trigger.ownerDocument.defaultView;
    if (!win) return;
    const timer = win.setTimeout(run, delay);
    pendingTimer = () => win.clearTimeout(timer);
  }

  onDestroy(() => {
    cancelTimer();
    fallback?.hide();
  });

  function close(restoreFocus = false) {
    cancelTimer();
    blocked = hoveringTrigger;
    position = null;
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function select(value: DefaultViewMode) {
    close(true);
    if (mode !== value) onViewModeChange?.({ mode: value });
  }

  function focusOption(index: number) {
    popup?.querySelectorAll<HTMLButtonElement>("button")[(index + modes.length) % modes.length]?.focus({ preventScroll: true });
  }

  function open(hover = false) {
    cancelTimer();
    const win = trigger.ownerDocument.defaultView;
    if (!win || fallback) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = win.visualViewport;
    const bounds = trigger.closest(".fce-header")?.getBoundingClientRect();
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const left = Math.max(viewportLeft, bounds?.width ? bounds.left : viewportLeft) + 4;
    const top = (viewport?.offsetTop ?? 0) + 4;
    const right = Math.min(viewportLeft + (viewport?.width ?? win.innerWidth), bounds?.width ? bounds.right : Infinity) - 4;
    const bottom = top + (viewport?.height ?? win.innerHeight) - 8;
    const width = slot * modes.length + insetX * 2;
    const height = slot + insetY * 2;
    const y = rect.bottom + 4 + height <= bottom ? rect.bottom + 4 : rect.top - height - 4;
    if (right - left < width || y < top || y + height > bottom) {
      if (hover) return;
      const menu = new Menu();
      fallback = menu;
      menu.onHide(() => { fallback = null; });
      for (const value of modes) {
        menu.addItem(item => item.setTitle(names[value]).setChecked(mode === value).onClick(() => select(value)));
      }
      menu.showAtPosition({ x: rect.left, y: rect.bottom });
      return;
    }
    openedByHover = hover;
    position = { x: Math.max(left, Math.min(rect.left + (rect.width - width) / 2, right - width)), y };
    if (!hover) void tick().then(() => focusOption(modes.indexOf(mode)));
  }

  function enter(event: PointerEvent) {
    if (mobile || event.pointerType === "touch") return;
    hoveringTrigger = event.currentTarget === trigger;
    cancelTimer();
    if (!position && !blocked) schedule(() => open(true), 100);
  }

  function leave(event: PointerEvent) {
    if (mobile || event.pointerType === "touch") return;
    hoveringTrigger = blocked = false;
    cancelTimer();
    if (position) schedule(() => close(), 200);
  }

  function mountPopup(node: HTMLDivElement) {
    const doc = node.ownerDocument;
    const win = doc.defaultView;
    // The top layer escapes tiled stream clipping and retains the host theme.
    if (typeof node.showPopover === "function") {
      node.setAttribute("popover", "manual");
      node.showPopover();
    }
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(node) && !path.includes(trigger)) close();
    };
    const dismiss = () => close();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    };
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("focusin", outside, true);
    doc.addEventListener("keydown", keydown, true);
    doc.addEventListener("scroll", dismiss, true);
    win?.addEventListener("resize", dismiss);
    win?.addEventListener("blur", dismiss);
    win?.visualViewport?.addEventListener("resize", dismiss);
    return { destroy() {
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("focusin", outside, true);
      doc.removeEventListener("keydown", keydown, true);
      doc.removeEventListener("scroll", dismiss, true);
      win?.removeEventListener("resize", dismiss);
      win?.removeEventListener("blur", dismiss);
      win?.visualViewport?.removeEventListener("resize", dismiss);
    } };
  }

  function navigate(event: KeyboardEvent, index: number) {
    const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1
      : ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    cancelTimer();
    if (!position) open();
    else focusOption(index + step);
  }
</script>

{#snippet badge(value: DefaultViewMode)}
  <span class="fce-view-mode-pill" data-mode={value} class:is-active={mode === value} aria-hidden="true">
    <span class="fce-view-mode-pill-icon">
      {#if value === "query"}
        <span use:setIcon={"list-filter"}></span>
      {:else}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          {#if value === "cards"}
            <rect x="1.2" y="1.4" width="7.6" height="3.1" rx="0.9" fill="currentColor"></rect>
            <rect x="1.2" y="5.6" width="7.6" height="3.1" rx="0.9" fill="currentColor" opacity="0.7"></rect>
          {:else}
            <path d="M1.8 5.2L4 7.4L8.3 2.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path>
          {/if}
        </svg>
      {/if}
    </span>
  </span>
{/snippet}

<button type="button" class="fce-view-mode-switcher" class:is-mobile={mobile} bind:this={trigger}
  data-mode={mode} aria-label={labels.switcherLabel + " · " + names[mode]} aria-haspopup="menu"
  aria-expanded={!!position} aria-controls={position ? menuId : undefined}
  onpointerenter={enter} onpointerleave={leave}
  onkeydown={event => navigate(event, modes.indexOf(mode))}
  onclick={() => position && !openedByHover ? close(true) : open()}>
  {@render badge(mode)}
</button>
{#if position}
  <div class="fce-view-mode-options" class:is-mobile={mobile} bind:this={popup} use:mountPopup
    id={menuId} tabindex="-1" role="menu" aria-orientation="horizontal" aria-label={labels.switcherLabel}
    style:--fce-mode-slot={slot + "px"} style:--fce-mode-inset={insetY + "px " + insetX + "px"}
    style:--fce-mode-left={position.x + "px"} style:--fce-mode-top={position.y + "px"}
    onpointerenter={enter} onpointerleave={leave}>
    {#each modes as value, index}
      <button type="button" class="fce-view-mode-option" data-mode={value} role="menuitemradio" tabindex="-1"
        aria-checked={mode === value} aria-label={names[value]} title={names[value]}
        onkeydown={event => navigate(event, index)} onclick={() => select(value)}>
        {@render badge(value)}
      </button>
    {/each}
  </div>
{/if}

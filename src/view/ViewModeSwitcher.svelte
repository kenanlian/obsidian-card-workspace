<script lang="ts">
  import { setIcon } from "obsidian";
  import type { DefaultViewMode } from "../settings";
  import { VIEW_MODES as modes } from "../view-mode-colors";
  import type { UiStrings } from "../i18n";

  let { mode, labels, mobile, onViewModeChange }: {
    mode: DefaultViewMode;
    labels: UiStrings["tasks"]["view"];
    mobile: boolean;
    onViewModeChange?: (payload: { mode: DefaultViewMode }) => void;
  } = $props();

  const names = $derived({ cards: labels.cards, tasks: labels.toggle, query: labels.query });
  let group: HTMLDivElement;

  function navigate(event: KeyboardEvent, index: number) {
    const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1
      : ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const next = (index + step + modes.length) % modes.length;
    group.querySelectorAll("button")[next]?.focus();
  }
</script>

{#snippet badge(value: DefaultViewMode)}
  <span class="fce-view-mode-pill" data-mode={value} class:is-active={mode === value} aria-hidden="true">
    <span class="fce-view-mode-pill-icon">
      {#if value === "query"}
        <span use:setIcon={"list-filter"}></span>
      {:else}
        <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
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

<div class="fce-view-mode-switcher" class:is-mobile={mobile} bind:this={group}
  data-mode={mode} role="group" aria-label={labels.switcherLabel}>
  {#each modes as value, index}
    <button type="button" class="fce-view-mode-option" data-mode={value}
      aria-pressed={mode === value} aria-label={names[value]} title={names[value]}
      onkeydown={event => navigate(event, index)}
      onclick={() => { if (mode !== value) onViewModeChange?.({ mode: value }); }}>
      {@render badge(value)}
    </button>
  {/each}
</div>

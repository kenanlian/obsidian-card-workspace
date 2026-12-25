<script lang="ts">
  import { emptyQuery, queryEffective } from "../query";
  import type { QueryAction, QueryPanelState, QueryGroup } from "../query-types";
  import Group from "./QueryGroupEditor.svelte";
  import { queryStrings } from "./query-ui-strings";
  import { queryIcon } from "./query-ui";

  let { state: panel, language, onAction }: {
    state: QueryPanelState;
    language: keyof typeof queryStrings;
    onAction: (event: QueryAction) => void;
  } = $props();

  const t = $derived(queryStrings[language]);
  const active = $derived(queryEffective(panel.browse));
  let reset = $state(0);
  function clear() {
    reset++;
    onAction({ action: "edit", section: "browse", tree: emptyQuery() });
  }
</script>

{#snippet renderGroup(group: QueryGroup, change: (next: QueryGroup) => void, duplicate: () => void, remove: () => void)}
  <Group {group} state={panel} {t} {change} {duplicate} {remove} {renderGroup} />
{/snippet}

<div class="fce-query-editor">
  <div class="fce-q-row fce-q-header">
    <span class="fce-q-grow" aria-live="polite">{t.matched} <strong>{panel.count}</strong> / {panel.total}</span>
    {#if !panel.links}
      <div class="fce-q-actions">
        <button type="button" class="fce-q-icon" title={t.undo} aria-label={t.undo} disabled={!panel.canUndo}
          onclick={() => onAction({ action: "undo" })}><span use:queryIcon={"undo-2"}></span></button>
        <button type="button" class="fce-q-icon" title={t.redo} aria-label={t.redo} disabled={!panel.canRedo}
          onclick={() => onAction({ action: "redo" })}><span use:queryIcon={"redo-2"}></span></button>
      </div>
    {/if}
  </div>
  {#if panel.links}
    <section>
      <strong>{t[panel.links.direction]}</strong>
      <div>{panel.links.path}</div>
      <small>{t.paused}</small>
    </section>
  {:else}
    {#if panel.box}
      <section>
        <div class="fce-q-row">
          <strong class="fce-q-grow">{t.box}</strong>
          <small class:fce-q-warning={panel.saving === "error"} role="status">{t[panel.saving]}</small>
          {#if panel.saving === "error"}
            <button type="button" onclick={() => onAction({ action: "retry" })}>{t.retry}</button>
          {/if}
        </div>
        {#if panel.manualCount}<small>{t.manual} · {panel.manualCount}</small>{/if}
        {#if !queryEffective(panel.box)}
          <div class="fce-q-empty">
            <span use:queryIcon={"box"}></span>
            <strong>{t.emptyTitle}</strong>
            <small>{t.emptyHelp}</small>
            <small>{t.emptyBox}</small>
          </div>
        {:else if !panel.total}
          <small>{t.noMatches}</small>
        {/if}
        {#key panel.box.id}
          <Group {renderGroup} group={panel.box} state={panel} {t} change={tree => onAction({ action: "edit", section: "box", tree })} />
        {/key}
      </section>
    {/if}
    <section>
      <div class="fce-q-row">
        <strong class="fce-q-grow">{panel.box ? t.temporary : t.query}</strong>
        <button type="button" onclick={clear}>{t.clear}</button>
      </div>
      {#if panel.box && active && panel.total && !panel.count}
        <small>{t.filtered}</small>
      {:else if !active}
        <small>{panel.box ? t.temporaryHelp : t.noFilters}</small>
      {/if}
      {#key JSON.stringify([panel.box?.id, panel.browse.id, reset])}
        <Group {renderGroup} group={panel.browse} state={panel} {t} change={tree => onAction({ action: "edit", section: "browse", tree })} />
      {/key}
      {#if panel.box}
        {#if active && panel.manualCount}<small>{t.manualHelp}</small>{/if}
        <button type="button" disabled={!active || panel.saving === "pending"} onclick={() => onAction({ action: "merge" })}>{t.merge}</button>
      {:else}
        <button type="button" disabled={!active} onclick={() => onAction({ action: "saveAsBox" })}>{t.save}</button>
      {/if}
    </section>
  {/if}
</div>

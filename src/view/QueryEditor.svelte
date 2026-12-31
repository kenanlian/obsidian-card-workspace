<script lang="ts">
  import { emptyQuery, queryEffective } from "../query";
  import type { QueryAction, QueryPanelState, QueryGroup, QuerySection } from "../query-types";
  import QuerySelect from "./QuerySelect.svelte";
  import Group from "./QueryGroupEditor.svelte";
  import { queryStrings } from "./query-ui-strings";
  import { queryIcon, setQueryEditing } from "./query-ui";
  import { queryConditionCount } from "./stream-browse-state";

  let { state: panel, language, onAction }: {
    state: QueryPanelState;
    language: keyof typeof queryStrings;
    onAction: (event: QueryAction) => void;
  } = $props();

  const t = $derived(queryStrings[language]);
  const active = $derived(queryEffective(panel.browse));
  let rulesOpen = $state(true);
  let filtersOpen = $state(true);
  let activeRow = $state<string | null>(null);
  let editAll = $state(false);
  setQueryEditing({
    get active() { return activeRow; },
    get all() { return editAll; },
    select(row) { activeRow = row; },
  });
  function toggleEditing() {
    activeRow = null;
    editAll = !editAll;
    if (editAll) rulesOpen = filtersOpen = true;
  }

  let reset = $state(0);
  function clear() {
    reset++;
    onAction({ action: "edit", section: "browse", tree: emptyQuery() });
  }
</script>

{#snippet renderGroup(group: QueryGroup, change: (next: QueryGroup) => void, duplicate: () => void, remove: () => void)}
  <Group {group} state={panel} {t} {change} {duplicate} {remove} {renderGroup} />
{/snippet}

{#snippet heading(section: QuerySection, label: string, group: QueryGroup, expanded: boolean, toggle: () => void)}
  {@const count = queryConditionCount(group)}
  <button type="button" class="fce-q-title" aria-expanded={expanded} onclick={toggle}>
    <span use:queryIcon={expanded ? "chevron-down" : "chevron-right"}></span>
    {label}
    {#if count}<span class="fce-q-count">{count}</span>{/if}
  </button>
  {#if expanded}
    <div class="fce-q-logic">
      <QuerySelect label={t.group} value={group.operator} options={["and", "or", "not"] as const} names={t}
        change={operator => onAction({ action: "edit", section, tree: { ...group, operator } })} />
    </div>
  {:else if count}
    <small>{t[group.operator]}</small>
  {/if}
{/snippet}

<div class="fce-query-editor" lang={language}>
  <div class="fce-q-row fce-q-header">
    <span class="fce-q-grow" aria-live="polite">{t.matched} <strong>{panel.count}</strong> / {panel.total}</span>
    {#if !panel.links}
      <div class="fce-q-actions">
        <button type="button" class="fce-q-icon" title={editAll ? t.summaries : t.editAll}
          aria-label={editAll ? t.summaries : t.editAll} aria-pressed={editAll} onclick={toggleEditing}>
          <span use:queryIcon={editAll ? "chevrons-down-up" : "chevrons-up-down"}></span>
        </button>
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
          {@render heading("box", t.box, panel.box, rulesOpen, () => rulesOpen = !rulesOpen)}
          <small class:fce-q-warning={panel.saving === "error"} role="status">{t[panel.saving]}</small>
          {#if panel.saving === "error"}
            <button type="button" onclick={() => onAction({ action: "retry" })}>{t.retry}</button>
          {/if}
        </div>
        <div class="fce-q-body" hidden={!rulesOpen}>
          {#if panel.manualCount}<small>{t.manual} · {panel.manualCount}</small>{/if}
          {#if !queryEffective(panel.box)}
            <div class="fce-q-empty">
              <strong>{t.emptyTitle}</strong>
              <small>{t.emptyBox}</small>
            </div>
          {:else if !panel.total}
            <small>{t.noMatches}</small>
          {/if}
          {#key panel.box.id}
            <Group {renderGroup} group={panel.box} state={panel} {t} change={tree => onAction({ action: "edit", section: "box", tree })} />
          {/key}
        </div>
      </section>
    {/if}
    <section>
      <div class="fce-q-row">
        {@render heading("browse", panel.box ? t.temporary : t.query, panel.browse, filtersOpen, () => filtersOpen = !filtersOpen)}
        <button type="button" class="fce-q-icon" title={t.clear} aria-label={t.clear} onclick={clear}>
          <span use:queryIcon={"list-x"}></span>
        </button>
      </div>
      <div class="fce-q-body" hidden={!filtersOpen}>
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
          <button type="button" disabled={!active || panel.saving === "pending"} onclick={() => onAction({ action: "merge" })}><span use:queryIcon={"merge"}></span>{t.merge}</button>
        {:else}
          <button type="button" disabled={!active} onclick={() => onAction({ action: "saveAsBox" })}><span use:queryIcon={"package-plus"}></span>{t.save}</button>
        {/if}
      </div>
    </section>
  {/if}
</div>

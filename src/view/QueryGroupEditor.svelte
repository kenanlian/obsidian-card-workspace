<script lang="ts">
  import { tick, onDestroy, type Snippet } from "svelte";
  import { emptyQuery, newQueryId } from "../query";
  import type { QueryCondition, QueryGroup, QueryNode, QueryPanelState } from "../query-types";
  import { queryIcon, queryMenu } from "./query-ui";
  import type { QueryStrings } from "./query-ui-strings";
  import QuerySelect from "./QuerySelect.svelte";
  import Condition from "./QueryCondition.svelte";

  let { group, state: panel, t, change, duplicate, remove, renderGroup }: {
    renderGroup: Snippet<[QueryGroup, (next: QueryGroup) => void, () => void, () => void]>;
    group: QueryGroup;
    state: QueryPanelState;
    t: QueryStrings;
    change: (next: QueryGroup) => void;
    duplicate?: () => void;
    remove?: () => void;
  } = $props();

  let folded = $state(false);
  let pending = $state.raw<QueryCondition[]>([]);
  const ids = $derived(new Set(group.children.map(c => c.id)));
  const rows = $derived([...group.children, ...pending.filter(c => !ids.has(c.id))]);
  $effect(() => {
    if (pending.some(c => ids.has(c.id))) pending = pending.filter(c => !ids.has(c.id));
  });

  let nameTimer: ReturnType<typeof setTimeout> | undefined;
  let name = $derived(group.name ?? "");
  onDestroy(() => clearTimeout(nameTimer));
  function rename() {
    clearTimeout(nameTimer);
    if (name !== (group.name ?? "")) change({ ...group, name });
  }

  function replace(node: QueryNode) {
    change({ ...group, children: ids.has(node.id)
      ? group.children.map(c => c.id === node.id ? node : c)
      : [...group.children, node] });
  }
  function copy(node: QueryNode): QueryNode {
    const id = newQueryId();
    return node.kind === "group" ? { ...node, id, children: node.children.map(copy) } : { ...node, id };
  }
  function erase(id: string) {
    if (ids.has(id)) change({ ...group, children: group.children.filter(c => c.id !== id) });
    else pending = pending.filter(c => c.id !== id);
  }
  function addCondition() {
    pending = [...pending, { id: newQueryId(), kind: "tag", operator: "has", tag: "" }];
  }
  let naming = $state(false);
  let nameField = $state.raw<HTMLInputElement>();
  function startNaming() {
    folded = false;
    naming = true;
    void tick().then(() => nameField?.select());
  }
</script>

<div class="fce-q-group">
  <div class="fce-q-row fce-q-logic">
    {#if remove}
      <button type="button" class="fce-q-icon" aria-expanded={!folded} aria-label={folded ? t.expand : t.collapse}
        onclick={() => folded = !folded}><span use:queryIcon={folded ? "chevron-right" : "chevron-down"}></span></button>
    {/if}
    {#if folded}
      <span class="fce-q-grow">{name || t[group.operator]} ({rows.length})</span>
    {:else}
      <QuerySelect label={t.group} value={group.operator} options={["and", "or", "not"] as const} names={t}
        change={operator => change({ ...group, operator })} />
    {/if}
    {#if duplicate && remove}
      <div class="fce-q-actions">
        <button type="button" class="fce-q-icon" aria-label={t.more} title={t.more}
          onclick={e => queryMenu(e.currentTarget, [
            { title: group.rule ? t.rule : t.name, icon: "pencil", run: startNaming },
            { title: t.duplicate, icon: "copy", run: duplicate },
          ])}><span use:queryIcon={"ellipsis"}></span></button>
        <button type="button" class="fce-q-icon" aria-label={t.remove} title={t.remove} onclick={remove}><span use:queryIcon={"trash-2"}></span></button>
      </div>
    {/if}
  </div>
  <div class="fce-q-branch" hidden={folded}>
    {#if naming || name}
      <input type="text" bind:this={nameField} aria-label={group.rule ? t.rule : t.name} placeholder={group.rule ? t.rule : t.name} value={name}
        oninput={e => { name = e.currentTarget.value; clearTimeout(nameTimer); nameTimer = setTimeout(rename, 250); }}
        onkeydown={e => { if (!e.isComposing && e.key === "Enter") nameField?.blur(); }}
        onblur={() => { naming = false; rename(); }} />
    {/if}
    {#each rows as row, i (row.id)}
      {#if row.kind === "group"}
        {@render renderGroup(row, replace, () => replace(copy(row)), () => erase(row.id))}
      {:else}
        <div class="fce-q-clause">
          <span class="fce-q-join">{i === 0 ? t.where : group.operator === "and" ? t.joinAnd : t.joinOr}</span>
          <Condition condition={row} state={panel} {t} change={replace}
            duplicate={ids.has(row.id) ? () => replace(copy(row)) : undefined} remove={() => erase(row.id)} />
        </div>
      {/if}
    {/each}
    <div class="fce-q-row fce-q-add">
      <button type="button" onclick={addCondition}><span use:queryIcon={"plus"}></span>{t.addCondition}</button>
      <button type="button" onclick={() => replace(emptyQuery())}><span use:queryIcon={"plus"}></span>{t.addGroup}</button>
    </div>
  </div>
</div>

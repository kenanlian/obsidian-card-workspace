<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import type { QueryCondition, QueryPanelState } from "../query-types";
  import type { PropertyScalarRef } from "../property-filter-settings";
  import type { QueryStrings } from "./query-ui-strings";
  import { comparisons, completeCondition, draftFor, operators, queryIcon, queryMenu, type ConditionDraft } from "./query-ui";
  import QuerySelect from "./QuerySelect.svelte";
  import QueryInput from "./QueryInput.svelte";

  let { condition, state: panel, t, change, duplicate, remove }: {
    condition: QueryCondition;
    state: QueryPanelState;
    t: QueryStrings;
    change: (next: QueryCondition) => void;
    duplicate?: () => void;
    remove: () => void;
  } = $props();

  let draft = $state(untrack(() => draftFor(condition)));
  let folded = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const signature = $derived(JSON.stringify(draftFor(condition)));
  const complete = $derived(completeCondition(condition.id, draft));
  const property = $derived(panel.properties.find(p => p.key.toLowerCase() === draft.key.trim().toLowerCase()));
  const keys = $derived(panel.properties.map(p => p.key));
  const paths = $derived(["/", ...panel.folders.filter(path => path && path !== "/")]);
  const summary = $derived([t[draft.kind], draft.key, t[draft.operator],
    complete && "values" in complete ? complete.values.map(v => v.kind === "missing" ? t.missing : String(v.value)).join(", ") :
      complete && ("value" in complete || "path" in complete || "tag" in complete) ? draft.value : ""].join(" "));

  // An inventory refresh can republish the same condition. Preserve unfinished edits.
  $effect(() => {
    const current = signature;
    untrack(() => {
      clearTimeout(timer);
      if (!complete || current !== JSON.stringify(draftFor(complete))) draft = draftFor(condition);
    });
  });
  onDestroy(() => clearTimeout(timer));

  function publish() {
    clearTimeout(timer);
    if (complete && signature !== JSON.stringify(draftFor(complete))) change(complete);
  }
  function edit(patch: Partial<ConditionDraft>, immediate = true) {
    draft = { ...draft, ...patch };
    clearTimeout(timer);
    if (immediate) publish();
    else timer = setTimeout(publish, 250);
  }
  let row: HTMLDivElement;
  const fieldIcon = $derived(draft.kind === "tag" ? "tags" : draft.kind === "folder" ? "folder" :
    property?.values.some(v => v.kind === "number") ? "hash" :
    property?.values.some(v => v.kind === "boolean") ? "check-square" : "text");
  const operatorGroups = $derived(draft.kind !== "property" ? [] :
    (["text", "number", "date"] as const).map(type => ({ label: t[type], items: comparisons[type] })));

  function chooseField(kind: QueryCondition["kind"], key = "") {
    if (draft.kind !== kind || draft.key !== key) {
      const types = new Set(panel.properties.find(p => p.key === key)?.values.map(v => v.kind));
      const type = types.size === 1 && types.has("number") ? "number" :
        types.size === 1 && types.has("boolean") ? "boolean" : "text";
      edit({ kind, key, value: "", operator: operators[kind][0],
        values: [{ kind: type, value: type === "boolean" ? "true" : "" }] });
    }
    void tick().then(() => {
      const control = row?.querySelector<HTMLElement>(".fce-q-value input, .fce-q-boolean select");
      (control ?? row?.querySelector("select"))?.focus();
    });
  }
  function choices(kind: PropertyScalarRef["kind"]) {
    return property?.values.flatMap(v => v.kind === kind && "value" in v ? [String(v.value)] : []) ?? [];
  }
  function updateScalar(index: number, kind: PropertyScalarRef["kind"], value: string, immediate = true) {
    edit({ values: draft.values.map((v, i) => i === index ? { kind, value } : v) }, immediate);
  }
</script>

<div class="fce-q-condition" bind:this={row} onfocusout={e => {
  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) publish();
}}>
  <div class="fce-q-line">
    {#if folded}
      <button type="button" class="fce-q-summary" aria-label={t.expand} title={summary} onclick={() => folded = false}>
        <span use:queryIcon={"chevron-right"}></span>{summary}
      </button>
    {:else}
      <div class="fce-q-pair">
        <QueryInput label={t.condition} icon={fieldIcon} focusOnMount={!duplicate}
          value={draft.kind === "property" ? draft.key : t[draft.kind]} choices={keys}
          field={{ tag: t.tag, folder: t.folder, placeholder: t.search, select: chooseField }}
          onEdit={key => chooseField("property", key)} />
        <div class="fce-q-operator">
          <QuerySelect label={t.operator} value={draft.operator} options={operators[draft.kind]} groups={operatorGroups} names={t}
            change={operator => edit({ operator })} />
        </div>
      </div>
      <div class="fce-q-value">
        {#if draft.kind === "folder"}
          <QueryInput label={t.folder} value={draft.value} choices={paths} onEdit={(value, now) => edit({ value }, now)} />
          <button type="button" class="fce-q-icon" title={t.subfolders} aria-label={t.subfolders} aria-pressed={draft.includeSubfolders}
            onclick={() => edit({ includeSubfolders: !draft.includeSubfolders })}><span use:queryIcon={"folder-tree"}></span></button>
        {:else if draft.kind === "tag"}
          {#if draft.operator === "has" || draft.operator === "lacks"}
            <QueryInput label={t.tag} value={draft.value} choices={panel.tags} onEdit={(value, now) => edit({ value }, now)} />
          {/if}
        {:else if ["eq", "neq", "any", "all", "none"].includes(draft.operator)}
          {#each draft.values as scalar, i}
            <div class="fce-q-scalar">
              <QuerySelect label={t.type} value={scalar.kind} options={["text", "number", "boolean", "missing"] as const} names={t}
                icon={scalar.kind === "missing" ? undefined : { text: "type", number: "hash", boolean: "check-square" }[scalar.kind]}
                change={kind => updateScalar(i, kind, kind === "boolean" ? "true" : "")} />
              {#if scalar.kind === "boolean"}
                <div class="fce-q-boolean">
                  <QuerySelect label={t.value} value={scalar.value as "true" | "false"} names={t} options={["true", "false"] as const}
                    change={value => updateScalar(i, scalar.kind, value)} />
                </div>
              {:else if scalar.kind !== "missing"}
                <QueryInput label={t.value} value={scalar.value} choices={choices(scalar.kind)}
                  onEdit={(value, now) => updateScalar(i, scalar.kind, value, now)} />
              {/if}
              {#if draft.values.length > 1}
                <button type="button" class="fce-q-icon" aria-label={t.remove}
                  onclick={() => edit({ values: draft.values.filter((_, n) => n !== i) })}><span use:queryIcon={"minus"}></span></button>
              {/if}
              {#if i === draft.values.length - 1}
                <button type="button" aria-label={t.addValue} title={t.addValue} class="fce-q-icon"
                  onclick={() => edit({ values: [...draft.values, { kind: "text", value: "" }] })}><span use:queryIcon={"plus"}></span></button>
              {/if}
            </div>
          {/each}
        {:else if ["on", "before", "after", "onOrBefore", "onOrAfter"].includes(draft.operator)}
          <input type="date" aria-label={t.date} value={draft.value} onchange={e => edit({ value: e.currentTarget.value })} />
        {:else if ["lastDays", "nextDays"].includes(draft.operator)}
          <input type="number" min="1" step="1" aria-label={t.days} placeholder={t.days} value={draft.value}
            oninput={e => edit({ value: e.currentTarget.value }, false)} />
        {:else if ["gt", "gte", "lt", "lte"].includes(draft.operator)}
          <QueryInput label={t.number} value={draft.value} choices={choices("number")} onEdit={(value, now) => edit({ value }, now)} />
        {:else if ["contains", "excludes", "starts", "ends"].includes(draft.operator)}
          <QueryInput label={t.value} value={draft.value} choices={choices("text")} onEdit={(value, now) => edit({ value }, now)} />
        {/if}
      </div>
    {/if}
    <div class="fce-q-actions">
      {#if duplicate && !folded}
        <button type="button" class="fce-q-icon" aria-label={t.more} title={t.more}
          onclick={e => queryMenu(e.currentTarget, [
            { title: t.duplicate, icon: "copy", run: duplicate },
            { title: t.collapse, icon: "chevron-up", run: () => folded = true },
          ])}><span use:queryIcon={"ellipsis"}></span></button>
      {/if}
      <button type="button" class="fce-q-icon" aria-label={t.remove} title={t.remove} onclick={remove}><span use:queryIcon={"trash-2"}></span></button>
    </div>
  </div>
  {#if complete?.kind === "folder" && complete.path && !panel.folders.includes(complete.path)}
    <small class="fce-q-warning">{t.missingFolder}</small>
  {:else if !complete && duplicate}
    <small>{t.incomplete}</small>
  {/if}
</div>

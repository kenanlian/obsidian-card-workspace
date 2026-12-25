<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { QueryCondition, QueryPanelState } from "../query-types";
  import type { PropertyScalarRef } from "../property-filter-settings";
  import type { QueryStrings } from "./query-ui-strings";
  import { completeCondition, draftFor, operators, queryIcon, type ConditionDraft } from "./query-ui";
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
  function changeKind(kind: QueryCondition["kind"]) {
    edit({ kind, key: "", value: "", operator: operators[kind][0], values: [{kind: "text", value: ""}] });
  }
  function choices(kind: PropertyScalarRef["kind"]) {
    return property?.values.flatMap(v => v.kind === kind && "value" in v ? [String(v.value)] : []) ?? [];
  }
  function updateScalar(index: number, kind: PropertyScalarRef["kind"], value: string, immediate = true) {
    edit({ values: draft.values.map((v, i) => i === index ? { kind, value } : v) }, immediate);
  }
</script>

<div class="fce-q-condition" onfocusout={e => {
  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) publish();
}}>
  <div class="fce-q-row">
    <button type="button" class="fce-q-icon" aria-expanded={!folded} aria-label={folded ? t.expand : t.collapse}
      onclick={() => folded = !folded}><span use:queryIcon={folded ? "chevron-right" : "chevron-down"}></span></button>
    {#if folded}
      <span class="fce-q-grow">{summary}</span>
    {:else}
      <select aria-label={t.condition} value={draft.kind} onchange={e => changeKind(e.currentTarget.value as QueryCondition["kind"])}>
        {#each ["tag", "folder", "property"] as kind}
          <option value={kind}>{t[kind as QueryCondition["kind"]]}</option>
        {/each}
      </select>
      <select aria-label={t.operator} value={draft.operator}
        onchange={e => edit({ operator: e.currentTarget.value as QueryCondition["operator"] })}>
        {#each operators[draft.kind] as op}
          <option value={op}>{t[op]}</option>
        {/each}
      </select>
    {/if}
    <div class="fce-q-actions">
      {#if duplicate}
        <button type="button" class="fce-q-icon" aria-label={t.duplicate} title={t.duplicate} onclick={duplicate}><span use:queryIcon={"copy"}></span></button>
      {/if}
      <button type="button" class="fce-q-icon" aria-label={t.remove} title={t.remove} onclick={remove}><span use:queryIcon={"trash-2"}></span></button>
    </div>
  </div>
  {#if !folded}
    <div class="fce-q-row">
      {#if draft.kind === "folder"}
        <QueryInput label={t.folder} value={draft.value} choices={paths} onEdit={(value, now) => edit({ value }, now)} />
        <label><input type="checkbox" checked={draft.includeSubfolders}
          onchange={e => edit({ includeSubfolders: e.currentTarget.checked })} />{t.subfolders}</label>
        {#if complete?.kind === "folder" && complete.path && !panel.folders.includes(complete.path)}
          <span class="fce-q-warning">{t.missingFolder}</span>
        {/if}
      {:else if draft.kind === "tag"}
        {#if draft.operator === "has" || draft.operator === "lacks"}
          <QueryInput label={t.tag} value={draft.value} choices={panel.tags} onEdit={(value, now) => edit({ value }, now)} />
        {/if}
      {:else}
        <QueryInput label={t.key} value={draft.key} choices={keys} onEdit={(key, now) => edit({ key }, now)} />
        {#if ["eq", "neq", "any", "all", "none"].includes(draft.operator)}
          {#each draft.values as scalar, i}
            <div class="fce-q-row fce-q-scalar">
              <select aria-label={t.type} value={scalar.kind} onchange={e => {
                const kind = e.currentTarget.value as PropertyScalarRef["kind"];
                updateScalar(i, kind, kind === "boolean" ? "true" : "");
              }}>
                {#each ["text", "number", "boolean", "missing"] as type}
                  <option value={type}>{t[type as PropertyScalarRef["kind"]]}</option>
                {/each}
              </select>
              {#if scalar.kind === "boolean"}
                <select aria-label={t.value} value={scalar.value} onchange={e => updateScalar(i, scalar.kind, e.currentTarget.value)}>
                  <option value="true">{t.true}</option>
                  <option value="false">{t.false}</option>
                </select>
              {:else if scalar.kind !== "missing"}
                <QueryInput label={t.value} value={scalar.value} choices={choices(scalar.kind)}
                  onEdit={(value, now) => updateScalar(i, scalar.kind, value, now)} />
              {/if}
              {#if draft.values.length > 1}
                <button type="button" class="fce-q-icon" aria-label={t.remove}
                  onclick={() => edit({ values: draft.values.filter((_, n) => n !== i) })}><span use:queryIcon={"minus"}></span></button>
              {/if}
            </div>
          {/each}
          <button type="button" onclick={() => edit({ values: [...draft.values, { kind: "text", value: "" }] })}>+ {t.addValue}</button>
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
      {/if}
    </div>
    {#if !complete}<small>{t.incomplete}</small>{/if}
  {/if}
</div>

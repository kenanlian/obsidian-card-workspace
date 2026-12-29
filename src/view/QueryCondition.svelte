<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import type { QueryCondition, QueryPanelState } from "../query-types";
  import type { PropertyScalarRef } from "../property-filter-settings";
  import type { QueryStrings } from "./query-ui-strings";
  import {
    changeOperator, completeCondition, draftFor, fieldType, initialScalar, operandKind, operators,
    propertyIcons, queryIcon, queryMenu, type ConditionDraft,
  } from "./query-ui";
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
  const properties = $derived(new Map(panel.properties.map(p => [p.key, p])));
  const property = $derived(properties.get(draft.key.trim().toLowerCase()));
  const keys = $derived([...properties.keys()]);
  const type = $derived(fieldType(property, draft.key.toLowerCase()));
  const isList = $derived(type === "list" || type === "tags");
  const operand = $derived(draft.kind === "folder" ? "folder" :
    draft.kind === "tag" ? (draft.operator === "has" || draft.operator === "lacks" ? "tag" : "none") :
    operandKind(draft.operator));
  const scalarCount = $derived(operand === "single" || operand === "multiple" ? draft.values.length : 0);
  const scalarKinds = $derived.by(() => {
    const kinds = new Set<PropertyScalarRef["kind"]>();
    if (type === "list") {
      for (const value of property?.values ?? []) if (value.kind !== "missing") kinds.add(value.kind);
    }
    if (!kinds.size) kinds.add(initialScalar(type).kind);
    return [...kinds];
  });
  const operatorNames = $derived(draft.kind !== "property" ? t : {
    ...t, empty: t.presentEmpty,
    ...(isList ? { eq: t.includes, neq: t.omits } : {}),
    ...(type === "datetime" ? { on: t.eq, notOn: t.neq } : {}),
  });
  const boolNames = $derived(type === "checkbox" ? { true: t.checked, false: t.unchecked } : t);
  const options = $derived.by(() => {
    const choices: readonly QueryCondition["operator"][] = operators[draft.kind === "property" ? type : draft.kind];
    // Keep the active condition visible if the vault type changed or it came from an older query.
    return choices.includes(draft.operator) ? choices : [draft.operator, ...choices];
  });
  const paths = $derived(["/", ...panel.folders.filter(path => path && path !== "/")]);
  function scalarLabel(v: PropertyScalarRef) {
    if (v.kind === "missing") return t.missing;
    if (v.kind === "boolean") return boolNames[v.value ? "true" : "false"];
    return String(v.value);
  }
  const summary = $derived([t[draft.kind], draft.key, operatorNames[draft.operator],
    complete && "values" in complete ? complete.values.map(scalarLabel).join(", ") :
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
  const fieldIcon = $derived(draft.kind === "tag" ? "tags" : draft.kind === "folder" ? "folder" : propertyIcons[type]);

  function chooseField(kind: QueryCondition["kind"], key = "") {
    if (draft.kind !== kind || draft.key !== key) {
      const item = properties.get(key.toLowerCase());
      const next = fieldType(item, key.toLowerCase());
      edit({ kind, key, value: "", operator: operators[kind === "property" ? next : kind][0],
        values: [initialScalar(next, item)] });
    }
    void tick().then(() => {
      row?.querySelector<HTMLSelectElement>(".fce-q-operator select")?.focus();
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
      <div class="fce-q-pair" class:is-valueless={operand === "none"}>
        <QueryInput label={t.condition} icon={fieldIcon} focusOnMount={!duplicate}
          value={draft.kind === "property" ? draft.key : t[draft.kind]} choices={keys}
          field={{ tag: t.tag, folder: t.folder, placeholder: t.search, iconFor: key => propertyIcons[fieldType(properties.get(key), key)], select: chooseField }}
          onEdit={key => chooseField("property", key)} />
        <div class="fce-q-operator">
          <QuerySelect label={t.operator} value={draft.operator} options={options} names={operatorNames}
            change={operator => edit(changeOperator(draft, operator, type, property))} />
        </div>
      </div>
      <div class="fce-q-value" class:is-stacked={scalarCount > 1}>
        {#if operand === "folder"}
          <QueryInput label={t.folder} value={draft.value} choices={paths} onEdit={(value, now) => edit({ value }, now)} />
          <button type="button" class="fce-q-icon" title={t.subfolders} aria-label={t.subfolders} aria-pressed={draft.includeSubfolders}
            onclick={() => edit({ includeSubfolders: !draft.includeSubfolders })}><span use:queryIcon={"folder-tree"}></span></button>
        {:else if operand === "tag"}
          <QueryInput label={t.tag} value={draft.value} choices={panel.tags} onEdit={(value, now) => edit({ value }, now)} />
        {:else if operand === "single" || operand === "multiple"}
          {#each draft.values as scalar, i}
            <div class="fce-q-scalar">
              {#if scalarKinds.length > 1 || !scalarKinds.includes(scalar.kind)}
                <QuerySelect label={t.type} value={scalar.kind} names={t}
                  options={scalarKinds.includes(scalar.kind) ? scalarKinds : [scalar.kind, ...scalarKinds]}
                  icon={scalar.kind === "missing" ? undefined : { text: "type", number: "hash", boolean: "check-square" }[scalar.kind]}
                  change={kind => updateScalar(i, kind, kind === "boolean" ? "true" : "")} />
              {/if}
              {#if scalar.kind === "boolean"}
                <div class="fce-q-boolean">
                  <QuerySelect label={t.value} value={scalar.value as "true" | "false"} names={boolNames} options={["true", "false"] as const}
                    change={value => updateScalar(i, scalar.kind, value)} />
                </div>
              {:else if scalar.kind === "number"}
                <input type="number" step="any" aria-label={t.value} placeholder={t.number} value={scalar.value}
                  oninput={e => updateScalar(i, "number", e.currentTarget.value, false)} />
              {:else if scalar.kind !== "missing"}
                <QueryInput label={t.value} value={scalar.value} choices={choices(scalar.kind)}
                  onEdit={(value, now) => updateScalar(i, scalar.kind, value, now)} />
              {/if}
              {#if draft.values.length > 1}
                <button type="button" class="fce-q-icon" aria-label={t.remove}
                  onclick={() => edit({ values: draft.values.filter((_, n) => n !== i) })}><span use:queryIcon={"minus"}></span></button>
              {/if}
              {#if operand === "multiple" && i === draft.values.length - 1}
                <button type="button" aria-label={t.addValue} title={t.addValue} class="fce-q-icon"
                  onclick={() => edit({ values: [...draft.values, initialScalar(type, property)] })}><span use:queryIcon={"plus"}></span></button>
              {/if}
            </div>
          {/each}
        {:else if operand === "calendar"}
          {#if draft.value ? draft.value.includes("T") : type === "datetime"}
            <input type="datetime-local" step="1" aria-label={t.datetime} value={draft.value}
              onchange={e => edit({ value: e.currentTarget.value.replace(/\.000$/, "") })} />
          {:else}
            <input type="date" aria-label={t.date} value={draft.value} onchange={e => edit({ value: e.currentTarget.value })} />
          {/if}
        {:else if operand === "days"}
          <input type="number" min="1" step="1" aria-label={t.days} placeholder={t.days} value={draft.value}
            oninput={e => edit({ value: e.currentTarget.value }, false)} />
        {:else if operand === "number"}
          <input type="number" step="any" aria-label={t.number} placeholder={t.number} value={draft.value}
            oninput={e => edit({ value: e.currentTarget.value }, false)} />
        {:else if operand === "text"}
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

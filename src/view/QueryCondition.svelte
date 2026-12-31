<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import type { QueryCondition, QueryPanelState } from "../query-types";
  import type { PropertyScalarRef } from "../property-filter-settings";
  import type { QueryStrings } from "./query-ui-strings";
  import {
    changeOperator, completeCondition, draftFor, fieldType, getQueryEditing, initialScalar, operandKind, operators,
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
  const editing = getQueryEditing();
  const rowId = $props.id();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const signature = $derived(JSON.stringify(draftFor(condition)));
  const complete = $derived(completeCondition(condition.id, draft));
  const expanded = $derived(editing.all || editing.active === rowId || !complete);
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
  const fieldLabel = $derived(draft.kind === "property" ? draft.key : t[draft.kind]);
  const valueLabel = $derived.by(() => {
    if (!complete) return "";
    if (complete.kind === "tag") return complete.tag ? "#" + complete.tag : "";
    if (complete.kind === "folder") return complete.path || "/";
    if ("values" in complete) return complete.values.map(scalarLabel).join(", ");
    if ("value" in complete) return String(complete.value);
    return "";
  });
  const operatorLabel = $derived(operand === "days"
    ? operatorNames[draft.operator].replace(" N ", " " + valueLabel + " ")
    : operatorNames[draft.operator]);
  const recursive = $derived(complete?.kind === "folder" && complete.includeSubfolders);
  const summary = $derived([fieldLabel, operatorLabel,
    operand === "days" ? "" : valueLabel, recursive ? t.recursive : ""].filter(Boolean).join(" "));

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

  async function expand(event: MouseEvent) {
    const part = (event.target as Element).closest<HTMLElement>("[data-part]")?.dataset.part;
    editing.select(rowId);
    await tick();
    const selector = part === "field" ? ".fce-q-field input"
      : part === "operator" ? ".fce-q-operator select"
      : ".fce-q-value input, .fce-q-boolean select";
    (row?.querySelector<HTMLElement>(selector) ?? row?.querySelector<HTMLSelectElement>(".fce-q-operator select"))?.focus();
  }
  function finish() {
    if (!complete || editing.all) return;
    publish();
    editing.select(null);
    void tick().then(() => row?.querySelector<HTMLButtonElement>(".fce-q-summary")?.focus());
  }
  function handleKey(event: KeyboardEvent) {
    if (event.isComposing || event.defaultPrevented || !expanded || editing.all || !complete) return;
    if (event.key === "Escape" || (event.key === "Enter" && (event.target as Element).matches('input:not([role="combobox"])'))) {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  }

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

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Delegate shortcuts from the native controls after their own key handlers.) -->
<div class="fce-q-condition" bind:this={row} role="group" onkeydown={handleKey}
  onfocusout={e => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) publish();
  }}>
  {#if !expanded}
    <button type="button" class="fce-q-summary" title={summary} aria-label={summary} onclick={expand}>
      <span use:queryIcon={fieldIcon} data-part="field"></span>
      <span class="fce-q-description">
        <span data-part="field">{fieldLabel}</span>
        <span data-part="operator">{operatorLabel}</span>
        {#if valueLabel && operand !== "days"}<strong>{valueLabel}</strong>{/if}
        {#if recursive}<small>{t.recursive}</small>{/if}
      </span>
    </button>
  {:else}
    <div class="fce-q-line" onfocusin={() => editing.select(rowId)}>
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
      <div class="fce-q-actions">
        <button type="button" class="fce-q-icon" aria-label={t.more} title={t.more}
          onclick={e => queryMenu(e.currentTarget, [
            ...(duplicate ? [{ title: t.duplicate, icon: "copy", run: duplicate }] : []),
            { title: t.remove, icon: "trash-2", run: remove },
          ])}><span use:queryIcon={"ellipsis"}></span></button>
        {#if !editing.all}
          <button type="button" class="fce-q-icon" aria-label={t.done} title={t.done} disabled={!complete} onclick={finish}>
            <span use:queryIcon={"check"}></span>
          </button>
        {/if}
      </div>
    </div>
  {/if}
  {#if complete?.kind === "folder" && complete.path && !panel.folders.includes(complete.path)}
    <small class="fce-q-warning">{t.missingFolder}</small>
  {:else if !complete && duplicate}
    <small>{t.incomplete}</small>
  {/if}
</div>

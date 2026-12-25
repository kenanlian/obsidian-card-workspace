<script lang="ts" generics="T extends string">
  import { queryIcon } from "./query-ui";
  let { label, value, options, groups = [], names, icon, change }: {
    label: string;
    value: T;
    options: readonly T[];
    groups?: { label: string; items: readonly T[] }[];
    names: Record<T, string>;
    icon?: string;
    change: (next: T) => void;
  } = $props();
</script>

<div class="fce-q-select" title={names[value]}>
  {#if icon}
    <span use:queryIcon={icon}></span>
  {:else}
    <span class="fce-q-caption">{names[value]}</span>
    <span use:queryIcon={"chevrons-up-down"}></span>
  {/if}
  <select aria-label={label} {value} onchange={e => change(e.currentTarget.value as T)}>
    {#each options as option}
      <option value={option}>{names[option]}</option>
    {/each}
    {#each groups as group}
      <optgroup label={group.label}>
        {#each group.items as option}
          <option value={option}>{names[option]}</option>
        {/each}
      </optgroup>
    {/each}
  </select>
</div>

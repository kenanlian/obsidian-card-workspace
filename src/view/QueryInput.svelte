<script lang="ts">
  let { value, label, choices = [], onEdit }: {
    value: string;
    label: string;
    choices?: string[];
    onEdit: (text: string, immediate: boolean) => void;
  } = $props();

  let open = $state(false);
  let selected = $state(-1);
  const matches = $derived.by(() => {
    const result = [];
    if (open) {
      const needle = value.toLowerCase();
      for (const item of choices) {
        if (item !== value && item.toLowerCase().includes(needle)) result.push(item);
        if (result.length === 8) break;
      }
    }
    return result;
  });

  function choose(item: string) {
    open = false;
    onEdit(item, true);
  }

  function keydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === "Escape") open = false;
    if (!matches.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      selected = (selected + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
    } else if (e.key === "Enter" && matches[selected] !== undefined) {
      e.preventDefault();
      choose(matches[selected]);
    }
  }
</script>

<div class="fce-q-input" onfocusout={e => {
  if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node)) open = false;
}}>
  <input type="text" aria-label={label} placeholder={label} {value} autocomplete="off"
    onfocus={() => { open = true; selected = -1; }} onkeydown={keydown}
    oninput={e => { selected = -1; open = true; onEdit(e.currentTarget.value, false); }} />
  {#if matches.length}
    <div class="fce-q-options">
      {#each matches as item, i}
        <button class:is-selected={i === selected} type="button" onmousedown={e => e.preventDefault()}
          onclick={() => choose(item)}>{item}</button>
      {/each}
    </div>
  {/if}
</div>

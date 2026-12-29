<script lang="ts">
  import { tick } from "svelte";
  import { queryIcon } from "./query-ui";

  // A field name is chosen explicitly. Literal values support free typing as well.
  let { value, label, choices = [], onEdit, field, icon, focusOnMount = false }: {
    value: string;
    label: string;
    choices?: string[];
    onEdit: (text: string, immediate: boolean) => void;
    field?: { tag: string; folder: string; placeholder: string; iconFor: (key: string) => string; select: (kind: "folder" | "tag") => void };
    icon?: string;
    focusOnMount?: boolean;
  } = $props();

  const id = $props.id();
  let input: HTMLInputElement;
  let open = $state(false);
  let search = $state("");
  let selected = $state(-1);
  const matches = $derived.by(() => {
    const result: { text: string; kind?: "folder" | "tag"; icon?: string }[] = [];
    if (!open) return result;
    const needle = search.trim().toLowerCase();
    if (field) {
      for (const kind of ["tag", "folder"] as const) {
        if (field[kind].toLowerCase().includes(needle)) result.push({ text: field[kind], kind, icon: kind === "tag" ? "tags" : "folder" });
      }
    }
    for (const item of choices) {
      if (item.toLowerCase() === needle && needle) result.unshift({ text: item, icon: field?.iconFor(item) });
      else if (item.toLowerCase().includes(needle)) result.push({ text: item, icon: field?.iconFor(item) });
      if (result.length === 60) break;
    }
    if (field && needle && !result.some(item => !item.kind && item.text.toLowerCase() === needle)) {
      result.push({ text: search.trim(), icon: "plus" });
    }
    return result;
  });

  function initialFocus(el: HTMLInputElement) {
    if (focusOnMount) void tick().then(() => { if (el.isConnected) el.focus(); });
  }

  function show() {
    if (open) return;
    search = "";
    open = true;
    selected = -1;
    if (!field) input.select();
  }

  function choose(index: number) {
    const item = matches[index];
    if (!item) return;
    open = false;
    if (item.kind) field?.select(item.kind);
    else onEdit(item.text, true);
  }

  function keydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      open = false;
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
      const n = matches.length;
      if (!n) return;
      selected = e.key === "ArrowDown" ? (selected + 1) % n : selected <= 0 ? n - 1 : selected - 1;
      void tick().then(() => input.ownerDocument.getElementById(id + "-" + selected)?.scrollIntoView?.({ block: "nearest" }));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selected >= 0) choose(selected);
      else if (open && field && search.trim()) choose(0);
      else if (field) show();
      else { open = false; onEdit(input.value, true); }
    }
  }

  function mountList(node: HTMLDivElement) {
    const win = input.ownerDocument.defaultView;
    if (!win) return;
    if (typeof node.showPopover === "function") {
      node.setAttribute("popover", "manual");
      node.showPopover();
    }
    const viewport = win.visualViewport;
    function place() {
      if (!win) return;
      const rect = input.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + 5;
      const top = (viewport?.offsetTop ?? 0) + 5;
      const right = left + (viewport?.width ?? win.innerWidth) - 10;
      const bottom = top + (viewport?.height ?? win.innerHeight) - 10;
      const width = Math.min(right - left, Math.max(210, Math.min(380, rect.width + 12)));
      const below = bottom - rect.bottom - 5;
      const above = rect.top - top - 5;
      const up = below < 185 && above > below;
      node.style.width = width + "px";
      node.style.left = Math.max(left, Math.min(right - width, rect.left - 5)) + "px";
      node.style.maxHeight = Math.max(0, Math.min(280, up ? above : below)) + "px";
      node.style.top = (up ? rect.top - 5 : rect.bottom + 5) + "px";
      node.classList.toggle("opens-up", up);
    }
    function dismiss(e: Event) {
      if (!e.composedPath().includes(node) && e.target !== input) open = false;
    }
    place();
    const doc = input.ownerDocument;
    doc.addEventListener("pointerdown", dismiss, true);
    doc.addEventListener("scroll", dismiss, true);
    win.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return { destroy() {
      doc.removeEventListener("pointerdown", dismiss, true);
      doc.removeEventListener("scroll", dismiss, true);
      win.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    } };
  }
</script>

<div class="fce-q-input" class:fce-q-field={!!field}>
  {#if icon}<span class="fce-q-field-icon" use:queryIcon={icon}></span>{/if}
  <input bind:this={input} use:initialFocus type="text" role="combobox" aria-autocomplete="list"
    aria-label={label} aria-expanded={!!matches.length} aria-controls={matches.length ? id : undefined}
    aria-activedescendant={matches[selected] ? id + "-" + selected : undefined}
    placeholder={field?.placeholder ?? label} title={value || label}
    value={field && open ? search : value} autocomplete="off" spellcheck="false"
    onfocus={show} onclick={show} onblur={() => open = false} onkeydown={keydown}
    oninput={e => {
      selected = -1;
      open = true;
      search = e.currentTarget.value;
      if (!field) onEdit(search, false);
    }} />
  {#if field}<span class="fce-q-chevron" use:queryIcon={"chevrons-up-down"}></span>{/if}
  {#if matches.length}
    <div class="fce-q-options" use:mountList {id} role="listbox" aria-label={label}>
      {#each matches as item, i}
        <button id={id + "-" + i} role="option" aria-selected={i === selected} tabindex="-1"
          type="button" onmousedown={e => e.preventDefault()} onclick={() => choose(i)}>
          {#if item.icon}<span use:queryIcon={item.icon}></span>{/if}
          {item.text}
        </button>
      {/each}
    </div>
  {/if}
</div>

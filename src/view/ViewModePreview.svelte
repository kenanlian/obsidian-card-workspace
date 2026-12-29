<script lang="ts">
  import type { UiStrings } from "../i18n";
  import type { DefaultViewMode } from "../settings";
  import { viewModeColorStyle, type ViewModeColors } from "../view-mode-colors";
  import ViewModeSwitcher from "./ViewModeSwitcher.svelte";

  let { labels, initialColors, mobile }: {
    labels: UiStrings["tasks"]["view"];
    initialColors: ViewModeColors;
    mobile: boolean;
  } = $props();

  let mode = $state<DefaultViewMode>("cards");
  let colors = $derived(initialColors);

  export function show(value: DefaultViewMode, next: ViewModeColors) {
    colors = next;
    mode = value;
  }
</script>

<div class="fce-view-mode-preview" class:is-mobile={mobile} style={viewModeColorStyle(colors)}>
  <ViewModeSwitcher {labels} {mode} {mobile} onViewModeChange={event => { mode = event.mode; }} />
</div>

// Listen on the workspace so the edge never intercepts card clicks or drag handles.
export function trackNavigationPeek(root: HTMLElement, show: (top: number) => void, hide: () => void) {
  const doc = root.ownerDocument;
  const ownerWindow = doc.defaultView ?? window;
  const toggle = "[data-fce-nav-toggle]";
  let anchor: Element | null = null;
  let open = false;
  let inside = false;
  let dragging = false;
  let timer: number | undefined;
  let pending: "button" | "edge" | "close" | null = null;

  function cancel() {
    ownerWindow.clearTimeout(timer);
    pending = null;
  }
  function close() {
    cancel();
    open = false;
    hide();
  }
  function position() {
    const bounds = root.getBoundingClientRect();
    const bottom = anchor?.getBoundingClientRect().bottom ?? bounds.top;
    show(Math.max(0, bottom - bounds.top) + 8);
  }
  function leave() {
    inside = false;
    if (!open || dragging) { cancel(); return; }
    if (pending === "close") return;
    pending = "close";
    timer = ownerWindow.setTimeout(() => {
      pending = null;
      if (root.querySelector(".is-peeking input:focus") || doc.querySelector(".menu, .popover, .modal-container")) {
        leave();
      } else close();
    }, 250);
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== "mouse" || event.buttons) { cancel(); return; }
    const target = event.target as Element;
    if (open && target.closest(".is-peeking")) { inside = true; cancel(); return; }
    const button = target.closest(toggle);
    const left = root.getBoundingClientRect().left;
    const edge = event.clientX >= left && event.clientX < left + 6;
    if (!button && !edge) { leave(); return; }
    inside = true;
    const trigger = button ? "button" : "edge";
    if (open) { cancel(); return; }
    if (pending === trigger) return;
    cancel();
    pending = trigger;
    anchor = button ?? root.querySelector(toggle);
    timer = ownerWindow.setTimeout(() => {
      pending = null;
      open = true;
      position();
    }, button ? 150 : 250);
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Escape" && open && !doc.querySelector(".menu, .modal-container")) {
      if (root.querySelector(".is-peeking")?.contains(doc.activeElement)) root.querySelector<HTMLElement>(toggle)?.focus();
      close();
    }
  }
  function reposition() { if (open) position(); }
  function dragEnd() { dragging = false; if (!inside && open) leave(); }
  function dragStart() { dragging = true; inside = false; cancel(); }
  const observer = new ResizeObserver(reposition);
  observer.observe(root);
  const listeners = new ownerWindow.AbortController();
  const options = { signal: listeners.signal };
  root.addEventListener("pointerover", move, options);
  root.addEventListener("pointermove", move, options);
  root.addEventListener("pointerleave", leave, options);
  root.addEventListener("pointerdown", cancel, options);
  root.addEventListener("dragstart", dragStart, options);
  root.addEventListener("dragend", dragEnd, options);
  root.addEventListener("scroll", reposition, { ...options, capture: true });
  doc.addEventListener("keydown", key, options);
  return { close, destroy() { cancel(); observer.disconnect(); listeners.abort(); hide(); } };
}

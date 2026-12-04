# Custom desktop quick input validation

Implementation validation record, 2026-10-19. User behavior and setup are described in [note-input.md](note-input.md).

The separate [native properties validation record](quick-input-properties-validation.md) covers the production property editor in unsaved drafts, source fallback, focus/shortcut ownership and submission locks.

## Window and editor ownership

New drafts use same-origin `about:blank` desktop windows. They do not call `workspace.openPopoutLeaf`, construct workspace leaves, or participate in layout persistence. The old quick-input view remains registered only to discard restored layout entries.

The desktop adapter requests an initially hidden, transparent window with no system frame, thick frame, native rounded corners or shadow. It observes Electron's actual `did-create-window` constructor options and checks the target native window ID before allowing the document to become ready. Ignored options, missing capabilities and native-frame mode fail before any draft is revealed. Neither the host's `window.open` nor its main-process open handler is replaced.

Each document loads the installed host's local `enhance.js`, relays existing styles in cascade order, and incrementally synchronizes theme classes and font variables. CodeMirror owns its own generated styles. Host window-decoration classes are excluded. The native editor adapter supplies Markdown editing and focus scopes. Desktop drafts resolve configured editor shortcuts in the originating window. The local command picker passes the native draft editor to supported command callbacks.

The top grip uses `app-region: no-drag` and pointer capture so Chromium can display `grab` on hover and `grabbing` during movement. Native draggable regions suppress pointer events and do not honor that cursor styling. Movement applies screen-DIP deltas to the owning window's bounds without resizing it; pointer release, cancellation, capture loss, blur and disposal end the gesture. The eight edge resize handles remain separate.

The manager mounts the complete card/editor, synchronously measures layout, then shows and focuses the new window. It deliberately does **not** wait for `requestAnimationFrame`: the isolated host demonstrated that an initially hidden Electron window can withhold frames even with background throttling disabled. Opening never raises, refocuses, conceals, repositions or changes the pin state of existing drafts. New drafts are always on top by default, with their pin buttons initially pressed. Users can turn pinning off independently for each draft; unpinned drafts follow normal OS stacking. An older request that finishes late is shown with `showInactive()` and does not raise or refocus any other draft.

Abort signals close documents still initializing. Cancel, native window close, resource failure, the 10-second initialization deadline and plugin unload release the owned editor, event routing, observers and native-window references. Submission/retry ownership remains with the existing note creation service.

## Automated checks

Run the repository validation chain:

```sh
npm run lint && npm run check && npm run check:svelte && npm run build && npm test
```

Tests cover independent drafts and pins, untouched existing windows during and after ordinary/global opens (pinned and unpinned), constructor-option verification, target-handle ownership, ignored options, source/mouse screen placement, negative work areas, unsupported frames, pending-resource cancellation/timeouts, late initialization without reordering other windows, close during initial layout, editor focus scopes, incremental theme/cascade changes, keyboard cancellation, native editor failure, frozen retries and submitted writes completing after their window closes.

The full chain passes: **170 test files, 3,450 tests passed and 1 skipped**. Drag tests cover window isolation, negative screen coordinates, pointer identity, right-click exclusion, cancellation, blur, capture loss, cleanup and native movement failure. Production externals and sourcemap checks pass. No settings schema/version migration is required.

## Isolated real-host diagnostics

The harness creates its own temporary vault and profile, copies the current production bundle and styles, and never opens an existing vault:

```sh
node scripts/run-quick-input-obsidian.mjs \
  --executable /absolute/path/to/obsidian \
  --version 1.14.4 \
  --asar /absolute/path/to/obsidian-1.14.4.asar \
  --output /absolute/path/to/report.json \
  --xvfb
```

`--asar` is optional and installs an **updated** host package only inside the generated profile. To check an older application version, provide an isolated executable installation containing that version. `--xvfb` is for Linux virtual-display runs; omit it on a real desktop. The harness writes a JSON report and a companion card screenshot.

| Environment | Version | Result |
| --- | --- | --- |
| Linux, official 1.12.7 installer / Electron 39.8.3, Xvfb/software rendering | Obsidian 1.11.4 | Passed |
| Linux, same installer and display setup | Obsidian 1.14.4 | Passed |
| Windows | 1.11.4 and 1.14.4 / installer 1.12.7 | Not run |
| macOS | Supported host versions | Not run |

Obsidian 1.14.4 also passed three consecutive complete runs. Both isolated application versions verify:

- Native Markdown input (including inserted Chinese text), undo and redo; child Ctrl+Enter saves once and closes only its own window.
- Top-grip hover and drag emit native Electron `cursor-changed` events for `grab` and `grabbing`. Real pointer capture moves the native window by the expected delta without resizing it. CDP does not move the physical screen cursor, so this check injects deterministic screen DIPs into the cursor source; physical dragging and mixed-DPI movement still require manual acceptance.
- No workspace leaf/chrome in drafts; target native handles differ from the main handle; actual constructor options match the requested hidden, transparent, undecorated window.
- A previous draft remains visible with its text, bounds and pin state intact while the next document is held pending and after it opens; it receives no native show, hide or focus event during that open.
- Independent pin state, incremental light-theme/font changes and transparent document/body backgrounds.
- Opening a draft while the main window is hidden does not restore the main window.
- Successful global-shortcut registration and release; ten independent visible draft windows.
- Native window close, cancellation during initialization, and plugin unload release every quick-input window and the shortcut while preserving existing host windows.

The harness leaves any first-run native Settings window open and records pre-existing native window IDs, so teardown assertions cover only plugin-owned windows. A diagnostic that closed Settings before opening the first draft intermittently produced three stackless `illegal access` errors before quick-input work began. Electron documents a shared Node-loop teardown defect for same-process child windows ([upstream fix](https://github.com/electron/electron/pull/52964)); the isolated test no longer tears down unrelated host UI as part of its setup. Runtime page errors during the quick-input scenarios remain failing assertions.

Renderer screenshots have transparent pixels at all four outer corners. This validates the document contour, **not Windows DWM compositing**. Xvfb has no window manager, so the run does not establish physical stacking, minimize animations, Windows resize rendering or macOS behavior. Programmatically inserting Chinese text does not validate physical IME composition; registering a shortcut does not validate activation from another application.

## Windows acceptance still required

Record OS/build, Obsidian application and installer versions, frame style, theme and display scaling for:

- Light/dark themes against light, dark and colored desktop backgrounds: no white corner areas or second outline, including while resizing.
- 100%, 125%, 150% and 200% scaling; mixed-DPI displays, negative screen coordinates and display changes.
- Ten successive opens through the navigation button, command and global shortcut: earlier drafts never blank or disappear during preparation; focus ends in the newest draft. Check earlier drafts both in front of and behind the main window/another application, with and without pinning: opening must not explicitly bring earlier drafts forward. User activation of the main window may still cover an unpinned draft.
- Main window minimized, another application focused: physical global shortcut opens only the draft; Chinese IME, normal editor shortcuts, paste, undo/redo and sending continue to work.
- Per-window pinning, drag grip, all eight resize handles, minimum size and configured sizes for new drafts.
- Invalid destinations, failed send/retry, cancellation, system close during a send, plugin reload, vault close and application restart.

Use Obsidian or hidden frame mode and fully restart after changing the frame setting. Native frame mode remains explicitly unsupported. macOS Spaces/fullscreen/application hiding and Linux Wayland are outside the verified platform behavior.

## Editable draft controls (2026-10-27)

The extended `scripts/run-quick-input-properties-obsidian.mjs` harness passed on isolated Linux/Xvfb hosts using Obsidian 1.11.4 / Electron 39.2.7 and Obsidian 1.14.4 with the same installer. It verifies the title remains visible with the host inline-title setting disabled, shares the Markdown scrollport, and leaves initial focus in the body; native folder suggestions remain in the child document, search beyond the first twenty candidates and restore body focus; boxes remain open for multiple selections and persist the final note path; tags can be created in an empty draft and Ctrl+; focuses the new native property name; template target changes toggle property read-only state and restore editing. The existing property-type, comment preservation, pending-input flush, two-draft isolation, source fallback and cleanup checks also pass.

Node/jsdom coverage includes visibility normalization and layer persistence, settings bindings, long-body YAML parse reuse, folder-enumeration isolation, IME key guards, source frontmatter protection, numbered filenames, queued target-state changes, selected-box validation and retry after a successful note write. These automated checks do not replace the Windows/macOS and physical IME acceptance above. Also check 320px-wide windows with all five options enabled: the footer stays on one row, the folder name truncates, the send label collapses to its icon, and Cancel/Send remain available together.

## Popup protocol compatibility (2026-11-13)

Obsidian 1.15.1 requires a process token as the first `window.open` feature. The desktop adapter uses `requireApiVersion("1.15.1")` to select this protocol, obtains the token through the host's `popup-token` IPC channel, and preserves the requested hidden, transparent, undecorated window options. Earlier hosts retain the `popup` prefix without calling the unsupported IPC channel. A missing, malformed or unavailable token fails before opening a window; the adapter does not replace the host's window handler.

An isolated Windows smoke check passed against Obsidian 1.15.1 and 1.15.0 using the installed Electron 43.8.4 runtime and hidden frame mode. Each version used a generated vault and profile containing the production build. Checks covered native Markdown input with inserted Chinese text, two independent drafts, Cancel, Send saving the note, opening with the main window hidden, system close, plugin-unload cleanup, and actual constructor options for all four owned windows. This check does not extend the physical IME, desktop compositing or global-shortcut acceptance above.

Adapter regression tests cover both protocol prefixes, unavailable or malformed tokens, IPC failure, and constructor-option rejection under both protocols. The repository lint, type checks, production build and full test suite pass.


## Desktop editor parity harness

From the task worktree on macOS with locked npm dependencies installed, run:

```sh
node scripts/run-quick-input-parity-obsidian.mjs --revision HEAD --output "$TMPDIR/quick-input-parity.json"
```

The harness builds the requested local revision, installs it in a temporary vault and profile, and checks the running Obsidian version. It uses the local 1.15.1 app archive and the installed Obsidian executable. The JSON report identifies the revision, bundle hash, tested interactions and any failures. The math comparison saves screenshots beside the report, along with rule lists and glyph geometry in the JSON.

Keyboard and composition tests use Chromium automation. The PNG fixture delivers binary data to the editor through a clipboard event and leaves the system clipboard intact. Physical IME candidate selection, operating-system clipboard transport, and other operating systems require separate verification.

### Renderer errors during clipboard transfer

The rejected macOS arm64 run on Obsidian 1.15.1 / Electron 43.1.1 completed the clipboard assertions, including the saved PNG byte comparison. Its report counted six uncaught `illegal access` messages. The report format at that revision (`e7f7d17`) retained only their text.

Controls on the same installation used a fresh vault, with Card Workspace absent from the enabled plugin list. A fixture plugin read the API version. The two native child windows contained no editor or image.

| Condition at child-window close | Pairs of windows | Uncaught exceptions |
| --- | ---: | ---: |
| The surviving renderer still had Node callbacks pending | 7 | 42, six per pair |
| Identical Node workload, completed before close | 7 | 0 |
| Browser timers during close | 7 | 3 in one pair |

The first control's 42 raw DevTools events came from the surviving main page at `app://obsidian.md/index.html`. Each reported the string `illegal access`, execution context 1, line and column 0, with no JavaScript stack. The first six exception IDs were 1 through 6. A separate paired-window control with no added main-window work recorded zero exceptions over 30 pairs. This isolates a host failure that can produce the reported signature independently of clipboard data. The original six events have insufficient metadata for individual attribution. Electron identifies a shared Node event loop during same-process child teardown and records the fix on its 43.x branch in 43.5.0. [Electron investigation](https://releases.electronjs.org/pr/52964) · [43.x release record](https://releases.electronjs.org/pr/53041)

The parity fixture keeps first-run Settings in the main document and dismisses the visible modal. The draft windows still open and close independently through the application. Uncaught renderer errors from the browser context carry a timestamp, window, operation, URL and available source location. A temporary observer control threw a named error in a draft after the clipboard assertions completed. The report retained the passing assertions, the draft URL, phase and stack, and the runner exited 1. Use `--obsidian-app /absolute/path/to/Obsidian.app` for a separate installer comparison against the same local 1.15.1 app archive.

An independent CodeMirror regression test dispatches an image load after removing its widget and after disposing the editor. Before the fix, each case requested layout on the old editor. A mounted preview still requests layout on its first load. These tests cover the plugin's preview listener separately from the native renderer failure.

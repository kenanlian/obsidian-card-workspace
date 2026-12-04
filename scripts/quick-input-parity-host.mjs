// Disposable macOS fixture. Only the explicitly selected local app archive and
// installed dependencies are reused. All vault, profile and build files are fresh.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import { chromium } from "@playwright/test";

export async function startHost({ revision, remapped, onWebError, obsidianApp = "/Applications/Obsidian.app" }) {
  assert.equal(process.platform, "darwin");
  const root = await mkdtemp(path.join(tmpdir(), "quick-input-editor-parity-"));
  const vault = path.join(root, "vault");
  const profile = path.join(root, "profile");
  const config = path.join(vault, ".obsidian");
  const build = path.join(root, "build");
  const plugin = path.join(config, "plugins/card-workspace");
  const probe = path.join(config, "plugins/parity-fixture");
  let child, browser, exited;
  async function close() {
    await browser?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      if (!await Promise.race([exited.then(() => true), delay(2500, false, { ref: false })])) {
        child.kill("SIGKILL");
        await exited;
      }
    }
    await rm(root, { recursive: true, force: true });
  }
  try {
    await Promise.all([plugin, probe, profile, build].map(dir => mkdir(dir, { recursive: true })));
    revision = execFileSync("git", ["rev-parse", "--verify", revision + "^{commit}"], { encoding: "utf8" }).trim();
    const archive = execFileSync("git", ["archive", revision, "src", "scripts/build-options.mjs", "THIRD_PARTY_NOTICES",
      "package.json", "esbuild.config.mjs", "tsconfig.json", "manifest.json", "styles.css"], { maxBuffer: 32 * 1024 * 1024 });
    execFileSync("tar", ["-x", "-C", build], { input: archive });
    await symlink(path.resolve("node_modules"), path.join(build, "node_modules"), "dir");
    execFileSync(process.execPath, ["esbuild.config.mjs", "--production"], { cwd: build, stdio: "inherit" });
    for (const name of ["main.js", "manifest.json", "styles.css"]) await copyFile(path.join(build, name), path.join(plugin, name));
    const bundleHash = createHash("sha256").update(await readFile(path.join(plugin, "main.js"))).digest("hex");
    // Separate reader-only fixture plugin leaves the measured bundle byte-for-byte intact.
    await writeFile(path.join(probe, "manifest.json"), JSON.stringify({
      id: "parity-fixture", name: "Parity fixture", version: "1.0.0", minAppVersion: "1.15.1", description: "Read installed API version", author: "Local fixture",
    }));
    await writeFile(path.join(probe, "main.js"), 'const {Plugin,apiVersion}=require("obsidian");module.exports=class extends Plugin{onload(){window.parityApiVersion=apiVersion}}');
    await writeFile(path.join(profile, "obsidian.json"), JSON.stringify({ updateDisabled: true, vaults: { "abcdef1234567890": { path: vault, ts: Date.now(), open: true } } }));
    await copyFile(path.join(homedir(), "Library/Application Support/obsidian/obsidian-1.15.1.asar"), path.join(profile, "obsidian-1.15.1.asar"));
    await writeFile(path.join(config, "community-plugins.json"), '["parity-fixture","card-workspace"]');
    await writeFile(path.join(config, "core-plugins.json"), '["command-palette","file-explorer"]');
    await writeFile(path.join(config, "app.json"), JSON.stringify({ settingsPopoutWindow: false, livePreview: true, showInlineTitle: false, attachmentFolderPath: "Media", alwaysUpdateLinks: true }));
    if (remapped) await writeFile(path.join(config, "hotkeys.json"), JSON.stringify({
      "command-palette:open": [{ modifiers: ["Mod","Shift"], key: "P" }],
      "editor:open-search": [{ modifiers: ["Mod","Shift"], key: "J" }],
      "editor:toggle-bold": [{ modifiers: ["Mod", "Alt"], key: "B" }],
      "editor:toggle-highlight-blue": [{ modifiers: ["Mod", "Alt"], key: "H" }],
    }));
    await mkdir(path.join(vault, "Media"));
    await writeFile(path.join(vault, "Control.md"), "Control note\n\n$x$\n\nEnd");
    await writeFile(path.join(vault, "Parity link target.md"), "Link target\n");
    const offline = '(version 1)(allow default)(deny network-outbound (require-all (remote ip) (require-not (remote ip "localhost:*"))))';
    const executable = path.join(obsidianApp, "Contents/MacOS/Obsidian");
    child = spawn("/usr/bin/sandbox-exec", ["-p", offline, executable,
      "--no-sandbox", "--user-data-dir=" + profile, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
      "--disable-background-networking", "--lang=en-US"], { stdio: ["ignore", "ignore", "pipe"] });
    exited = once(child, "exit");
    let log = "";
    child.stderr.on("data", chunk => { log = (log + chunk).slice(-3000); });
    for (let i = 0; i < 180; i++) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error("Isolated Obsidian exited: " + log);
      const info = await readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
      if (info) {
        const [port, endpoint] = info.trim().split("\n");
        browser = await chromium.connectOverCDP("ws://127.0.0.1:" + port + endpoint);
        break;
      }
      await delay(150);
    }
    assert.ok(browser, "No DevTools endpoint in the generated profile");
    const context = browser.contexts()[0];
    // Observe the whole context, including first-run UI, new windows and cleanup.
    // A child target can disappear before a page-specific listener is attached.
    if (onWebError) context.on("weberror", onWebError);
    const main = context.pages()[0] ?? await context.waitForEvent("page");
    await main.waitForFunction(() => window.app?.vault?.adapter?.getBasePath?.());
    assert.equal(await realpath(await main.evaluate(() => app.vault.adapter.getBasePath())), await realpath(vault));
    await main.waitForFunction(() => window.parityApiVersion || /Trust author and enable plugins|信任作者/.test(document.body.innerText));
    if (!await main.evaluate(() => !!window.parityApiVersion)) {
      await main.getByRole("button", { name: /Trust author and enable plugins|信任作者/i }).click();
      await main.locator(".modal.mod-settings:visible").waitFor();
      assert.equal(context.pages().length, 1, "First-run Settings must belong to the main document");
      await main.keyboard.press("Escape");
      await main.locator(".modal.mod-settings").waitFor({ state: "hidden" });
    }
    await main.waitForFunction(() => window.parityApiVersion && app.plugins.plugins["card-workspace"]);
    await main.waitForFunction(() => app.workspace.layoutReady && app.commands.commands["command-palette:open"] &&
      ![...document.querySelectorAll(".modal-container")].some(el => el.getBoundingClientRect().height > 0));
    await main.bringToFront();
    // CDP can emulate document focus without activating the macOS application.
    // Obsidian itself assigns activeWindow on native focus.
    await main.evaluate(() => { electron.remote.app.focus({ steal: true }); window.electronWindow.show(); window.electronWindow.focus(); });
    await main.waitForFunction(() => window.activeWindow === window);
    const runtime = await main.evaluate(() => ({ obsidian: parityApiVersion, electron: process.versions.electron }));
    assert.equal(runtime.obsidian, "1.15.1");
    const draftPages = new WeakSet();
    const openDraft = async () => {
      const previous = new Set(context.pages());
      await main.evaluate(() => app.plugins.plugins["card-workspace"].openQuickInput(window));
      const page = context.pages().find(page => !previous.has(page));
      assert.ok(page, "Quick input failed to open an independent window");
      draftPages.add(page);
      page.setDefaultTimeout(4500);
      await page.locator(".cm-content").waitFor();
      await page.bringToFront();
      return page;
    };
    main.setDefaultTimeout(4500);
    return { main, vault, openDraft, draftPages, close, revision, bundleHash, runtime };
  } catch (error) {
    await close();
    throw error;
  }
}

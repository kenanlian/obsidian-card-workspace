import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function runImageLifecycle({ main, openDraft, vault, paste, seed, textOf, cancel, waitFor, png }) {
  const title = (page, value) => page.locator(".fce-quick-input-title").fill(value);
  const files = () => main.evaluate(() => app.vault.getFiles().map(file => file.path).sort());
  const send = async page => {
    await Promise.all([page.waitForEvent("close"), page.locator(".fce-quick-input-actions button.mod-cta").click()
      .catch(error => { if (!page.isClosed()) throw error; })]);
  };
  const binaryFiles = async () => (await files()).filter(name => name.endsWith(".png")).sort();
  const startImages = await binaryFiles();
  const undone = await openDraft();
  await title(undone, "Undone");
  await seed(undone, "Keep body\n");
  const inserted = await paste(undone);
  await undone.keyboard.press("Meta+z");
  assert.equal(await textOf(undone), "Keep body\n");
  await undone.keyboard.press("Meta+Shift+z");
  assert.equal(await textOf(undone), inserted);
  await undone.keyboard.press("Meta+z");
  await send(undone);
  assert.deepEqual(await binaryFiles(), startImages);
  assert.equal(await readFile(path.join(vault, "Undone.md"), "utf8"), "Keep body\n");

  await main.evaluate(async () => {
    await app.vault.createFolder("Final folder");
    await app.vault.createFolder("Final folder/Media");
    await app.vault.create("Final folder/Append target.md", "---\nkeep: original\n---\nExisting text");
    await app.vault.createBinary("Final folder/Media/parity.png", Uint8Array.of(6, 9, 12).buffer);
    app.vault.setConfig("attachmentFolderPath", "./Media");
    const plugin = app.plugins.plugins["card-workspace"];
    await plugin.settingsStore.updateFlat({ quickInput: { ...plugin.getSettings().quickInput, duplicateTitle: "append" } });
  });
  const deferred = await openDraft();
  await title(deferred, "Deferred owner");
  await paste(deferred);
  const append = await openDraft();
  await seed(append, "---\nignored: draft\n---\nNew body\n");
  const staged = await paste(append);
  await append.locator(".fce-quick-input-folder").click();
  await append.locator(".prompt-input:visible").fill("Final folder");
  await append.locator(".fce-quick-input-choice-row").getByText("Final folder", { exact: true }).first().click();
  await title(append, "Append target");
  await append.locator(".fce-quick-input-title").press("Enter");
  await send(append);
  const appended = await readFile(path.join(vault, "Final folder/Append target.md"), "utf8");
  assert.match(appended, /^---\nkeep: original\n---\nExisting text/);
  assert.ok(appended.includes("New body") && !appended.includes("ignored: draft"));
  const additions = (await binaryFiles()).filter(file => !startImages.includes(file));
  const appendedImage = additions.find(file => file !== "Final folder/Media/parity.png");
  assert.equal(additions.length, 2);
  assert.ok(appendedImage?.startsWith("Final folder/Media/"));
  assert.deepEqual(await readFile(path.join(vault, "Final folder/Media/parity.png")), Buffer.from([6, 9, 12]));
  assert.deepEqual(await readFile(path.join(vault, appendedImage)), Buffer.from(png, "base64"));
  assert.ok((await textOf(deferred)).includes("card-workspace-draft:"));
  await cancel(deferred);

  // Fault only the generated vault's one note create, after attachment creation.
  // Retry uses the real service and the same frozen request.
  await main.evaluate(() => {
    app.vault.setConfig("attachmentFolderPath", "Media");
    const create = app.vault.create;
    app.vault.create = function(path, ...args) {
      if (path === "Retry image.md") {
        this.create = create;
        throw new Error("Injected single note-write failure");
      }
      return create.call(this, path, ...args);
    };
  });
  const retry = await openDraft();
  await title(retry, "Retry image");
  await paste(retry);
  const preRetry = await binaryFiles();
  await retry.locator(".fce-quick-input-actions button.mod-cta").click();
  await retry.waitForFunction(() => document.querySelector(".fce-quick-input-title").disabled &&
    !document.querySelector(".fce-quick-input-actions button.mod-cta").disabled);
  const partial = (await binaryFiles()).filter(file => !preRetry.includes(file));
  assert.equal(partial.length, 1);
  assert.ok(!(await files()).includes("Retry image.md"));
  const notice = await main.evaluate(() => [document, ...[...app.plugins.plugins["card-workspace"].quickInputManager.sessions.values()]
    .map(s => s.window.win.document)].flatMap(doc => [...doc.querySelectorAll(".notice")].map(el => el.textContent)));
  assert.ok(notice.some(s => s.includes(partial[0])), "Partial-write notice must identify the written attachment");
  await send(retry);
  assert.deepEqual((await binaryFiles()).filter(file => !preRetry.includes(file)), partial);
  assert.ok((await files()).includes("Retry image.md"));

  // Delay the real vault operation to close the native window while its write
  // is pending. Releasing it lets the ordinary service own completion.
  await main.evaluate(() => {
    const create = app.vault.create;
    app.vault.create = async function(path, ...args) {
      if (path === "Closed while sending.md") {
        this.create = create;
        await new Promise(resolve => { window.finishClosedSubmission = resolve; });
      }
      return create.call(this, path, ...args);
    };
  });
  const closing = await openDraft();
  await title(closing, "Closed while sending");
  await paste(closing);
  const preClose = await binaryFiles();
  await closing.locator(".fce-quick-input-actions button.mod-cta").click();
  await main.waitForFunction(() => typeof window.finishClosedSubmission === "function");
  await closing.close();
  await main.evaluate(() => window.finishClosedSubmission());
  await waitFor(files, names => names.includes("Closed while sending.md"), "Submission did not finish after closing its draft");
  const afterClose = (await binaryFiles()).filter(file => !preClose.includes(file));
  assert.equal(afterClose.length, 1);
  assert.deepEqual(await readFile(path.join(vault, afterClose[0])), Buffer.from(png, "base64"));
  return { undoRedo: true, undoBeforeSend: true, staged, appended, appendedImage, siblingCancelled: true,
    partial, notice, retriedWithoutDuplicate: true, closedWhileSending: afterClose };
}

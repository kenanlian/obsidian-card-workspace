import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const privateUri = /card-workspace-draft:[\w-]+/;
const preview = "img.fce-draft-image-preview, .fce-draft-image-previews img";

async function copy(page) {
  await page.bringToFront();
  await page.locator(".cm-content:visible").first().focus();
  await page.keyboard.press("Meta+a");
  return page.evaluate(() => {
    const data = new DataTransfer();
    document.activeElement.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return Object.fromEntries(data.types.map(type => [type, data.getData(type)]));
  });
}

async function pasteFlavors(page, flavors) {
  await page.bringToFront();
  await page.locator(".cm-content:visible").first().focus();
  return page.evaluate(flavors => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(flavors)) data.setData(type, value);
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    return { types: data.types, prevented: event.defaultPrevented };
  }, flavors);
}

async function send(page) {
  await Promise.all([page.waitForEvent("close"), page.locator(".fce-quick-input-actions .mod-cta").click()
    .catch(error => { if (!page.isClosed()) throw error; })]);
}

async function decodeImage(page, selector) {
  const image = page.locator(selector).first();
  await image.waitFor({ state: "visible" });
  const decoded = await image.evaluate(async img => {
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  });
  assert.deepEqual(decoded, { width: 2, height: 2 });
  return decoded;
}

export async function runClipboardParity({ main, vault, openDraft, workspace, textOf, seed, paste, cancel, waitFor, png, markPhase }) {
  await workspace(main);
  const files = () => main.evaluate(() => app.vault.getFiles().map(file => file.path).sort());
  const original = await textOf(main);
  const result = { pairs: [], singleFlavors: {} };
  const left = "Before [[Parity link target]] ", right = " after";
  const title = (page, name) => page.locator(".fce-quick-input-title").fill(name);

  async function inspectNote(name) {
    const note = await readFile(path.join(vault, name + ".md"), "utf8");
    assert.ok(note.startsWith(left) && note.endsWith(right), "Copied selection lost surrounding Markdown");
    assert.doesNotMatch(note, privateUri);
    const binary = await main.evaluate(({ note, name }) => {
      const match = /!\[\[([^\]|]+)|!\[[^\]]*\]\(([^)]+)\)/.exec(note);
      const target = match?.[1] ?? match?.[2];
      return target && app.metadataCache.getFirstLinkpathDest(decodeURI(target), name + ".md")?.path;
    }, { name, note });
    assert.ok(binary?.startsWith("Media/"), "Note must link to a real vault attachment: " + note);
    assert.deepEqual(await readFile(path.join(vault, binary)), Buffer.from(png, "base64"));
    return { path: name + ".md", note, binary };
  }

  const normalizePngDestination = text => text.replace(/\((?:card-workspace-draft:[\w-]+|data:image\/png;[^)]+)\)/g, "(PNG)");
  async function pasteIntoDraft(page, flavors, sourceUri, nativeMarkdown) {
    await pasteFlavors(page, flavors);
    const text = await waitFor(() => textOf(page), text => privateUri.test(text), "Receiving draft did not stage the copied image");
    if (nativeMarkdown !== undefined) {
      assert.equal(normalizePngDestination(text), normalizePngDestination(nativeMarkdown),
        "Single-flavor paste must preserve Obsidian's own Markdown conversion");
    } else {
      assert.ok(text.startsWith(left) && text.endsWith(right), "Paste changed surrounding Markdown: " + JSON.stringify(text));
    }
    assert.notEqual(text.match(privateUri)[0], sourceUri, "Receiving draft retained the source draft's identifier");
    await decodeImage(page, preview);
    return text.match(privateUri)[0];
  }

  let savedFlavors, firstUri;
  for (const order of ["send recipient then cancel source", "send recipient then source", "cancel source then send recipient", "cancel recipient then send source"]) {
    markPhase(order + " / source paste and copy");
    const source = await openDraft(), sourceName = "Source " + (result.pairs.length + 1);
    const recipientName = "Recipient " + (result.pairs.length + 1);
    const initialFiles = await files();
    await title(source, sourceName);
    await seed(source, left);
    const staged = await paste(source);
    const sourceUri = staged.match(privateUri)[0];
    await source.keyboard.insertText(right);
    const flavors = await copy(source);
    for (const type of ["text/plain", "text/markdown", "text/html"]) {
      assert.ok(flavors[type]?.includes("Before") && flavors[type].includes("after"), "Missing surrounding text in " + type);
      assert.match(flavors[type], /data:image\/png[;,]/i, "Copied " + type + " needs self-contained PNG data");
      assert.ok(flavors[type].includes(png), "Copied " + type + " lost the original PNG bytes");
    }
    for (const [type, value] of Object.entries(flavors)) assert.doesNotMatch(value, privateUri, type);
    if (order.startsWith("cancel source")) { savedFlavors = flavors; firstUri = sourceUri; }
    markPhase(order + " / recipient paste");
    const recipient = await openDraft();
    await title(recipient, recipientName);
    await seed(recipient, "");
    const recipientUri = await pasteIntoDraft(recipient, flavors, sourceUri);
    assert.deepEqual(await files(), initialFiles);
    markPhase(order + " / send and cancel");
    const saved = [];
    if (order === "send recipient then cancel source") {
      await send(recipient);
      await cancel(source);
      saved.push(await inspectNote(recipientName));
    } else if (order === "send recipient then source") {
      await send(recipient); saved.push(await inspectNote(recipientName));
      assert.ok((await textOf(source)).includes(sourceUri));
      await send(source); saved.push(await inspectNote(sourceName));
      assert.notEqual(saved[0].binary, saved[1].binary);
    } else if (order.startsWith("cancel source")) {
      await cancel(source);
      assert.deepEqual(await files(), initialFiles);
      await decodeImage(recipient, preview);
      await send(recipient); saved.push(await inspectNote(recipientName));
    } else {
      await cancel(recipient);
      assert.deepEqual(await files(), initialFiles);
      await decodeImage(source, preview);
      await send(source); saved.push(await inspectNote(sourceName));
    }
    const added = (await files()).filter(name => !initialFiles.includes(name));
    assert.deepEqual(added, saved.flatMap(entry => [entry.path, entry.binary]).sort());
    assert.equal(await textOf(main), original);
    result.pairs.push({ order, sourceUri, recipientUri, saved });
  }

  // The copied source was cancelled. Paste after its disposal
  // proves that each standard flavor contains the bytes it advertises.
  for (const type of ["text/plain", "text/markdown", "text/html"]) {
    markPhase(type + " / ordinary note paste");
    const oneFlavor = { [type]: savedFlavors[type] };
    await workspace(main);
    await seed(main, "");
    await pasteFlavors(main, oneFlavor);
    const normal = await waitFor(() => textOf(main), text => text.includes(png) && text.includes("after"), "Ordinary single-flavor paste failed");
    markPhase(type + " / recipient paste and cancel");
    const receiver = await openDraft();
    await seed(receiver, "");
    const initialFiles = await files();
    result.singleFlavors[type] = { ordinary: normal, receivedUri: await pasteIntoDraft(receiver, oneFlavor, firstUri, normal) };
    await cancel(receiver);
    assert.deepEqual(await files(), initialFiles);
  }
  result.offeredTypes = Object.keys(savedFlavors);

  // A file-backed note receives the same complete copy payload after its source
  // closes. Exercise Obsidian's ordinary paste, save, then its reading renderer.
  markPhase("all clipboard formats / ordinary note paste");
  await workspace(main);
  await seed(main, "");
  await pasteFlavors(main, savedFlavors);
  await waitFor(() => textOf(main), text => text.includes("Before") && text.includes("after"), "Missing ordinary note paste");
  markPhase("all clipboard formats / save and reopen in reading view");
  await main.evaluate(async () => {
    const view = app.workspace.activeLeaf.view;
    await view.saveImmediately();
    const { leaf, file } = view;
    await leaf.setViewState({ type: "empty" });
    await leaf.openFile(file, { active: true, state: { mode: "preview" } });
  });
  const normal = await readFile(path.join(vault, "Control.md"), "utf8");
  assert.doesNotMatch(normal, privateUri);
  assert.ok(normal.includes(png), "Saved ordinary Markdown lost the source PNG bytes");
  try {
    result.ordinary = { text: normal, decoded: await decodeImage(main, ".markdown-preview-view img") };
  } catch (error) {
    const observed = await main.evaluate(() => ({
      state: app.workspace.activeLeaf.getViewState(), displayed: document.querySelector(".markdown-preview-view")?.innerText,
      images: [...document.querySelectorAll(".markdown-preview-view img")].map(img => [img.src, img.naturalWidth, img.naturalHeight]),
    }));
    throw new Error("Reading the saved ordinary note failed: " + JSON.stringify({ normal, observed }), { cause: error });
  }
  return result;
}

export async function runUnresolvedAttachment({ main, openDraft, workspace, seed, textOf, cancel, waitFor }) {
  await workspace(main);
  const files = () => main.evaluate(() => app.vault.getFiles().map(file => file.path).sort());
  const notices = () => main.evaluate(() => [document, ...[...app.plugins.plugins["card-workspace"].quickInputManager.sessions.values()]
    .map(s => s.window.win.document)].flatMap(doc => [...doc.querySelectorAll(".notice")].map(el => el.textContent)));
  const expectedNotice = await main.evaluate(() => app.plugins.plugins["card-workspace"].getUiStrings().noteInput.unresolvedDraftAttachment);
  const before = await files();
  const page = await openDraft();
  await page.locator(".fce-quick-input-title").fill("Unresolved image");
  await seed(page, "Keep");
  const unknown = "![stale.png](card-workspace-draft:00000000-0000-4000-a000-000000000000)";
  const pasted = await pasteFlavors(page, { "text/plain": unknown, "text/markdown": unknown,
    "text/html": '<!-- obsidian --><img alt="stale.png" src="card-workspace-draft:00000000-0000-4000-a000-000000000000">' });
  assert.equal(pasted.prevented, true);
  assert.equal(await textOf(page), "Keep");
  await waitFor(notices, list => list.includes(expectedNotice), "Draft paste did not explain how to repair a stale reference");
  // Source can also arrive through typing, a template, or older draft content.
  // Exercise the actual send handler, including editability for repair.
  await seed(page, "Keep " + unknown);
  await page.locator(".fce-quick-input-actions .mod-cta").click();
  const notice = await waitFor(notices, list => list.some(s => s !== expectedNotice && s.includes(expectedNotice)), "Missing failed Send notice");
  assert.deepEqual(await files(), before);
  assert.equal(page.isClosed(), false);
  const editable = await page.locator(".cm-content:visible").first().getAttribute("contenteditable");
  assert.equal(editable, "true");
  await cancel(page);
  await workspace(main);
  await seed(main, "Ordinary sentinel");
  await main.evaluate(() => { window.priorParityNotices = new Set(document.querySelectorAll(".notice")); });
  const ordinary = await pasteFlavors(main, { "text/plain": unknown, "text/markdown": unknown,
    "text/html": '<!-- obsidian --><img alt="stale.png" src="card-workspace-draft:00000000-0000-4000-a000-000000000000">' });
  assert.ok(ordinary.prevented);
  await main.waitForFunction(message => [...document.querySelectorAll(".notice")].some(el =>
    !window.priorParityNotices.has(el) && el.textContent.includes(message)), expectedNotice, { timeout: 4000 });
  await main.evaluate(() => app.workspace.activeLeaf.view.saveImmediately());
  assert.equal(await textOf(main), "Ordinary sentinel");
  const ordinarySaved = await main.evaluate(() => app.vault.read(app.workspace.activeLeaf.view.file));
  assert.equal(ordinarySaved, "Ordinary sentinel");
  assert.deepEqual(await files(), before);
  return { pasted, notice, editable, ordinary, ordinaryNotice: expectedNotice, ordinarySaved, files: before };
}

// Production panel and CSS in Chromium; synthetic host, no real vault or mobile-device claim.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import sveltePlugin from 'esbuild-svelte';
import { chromium } from '@playwright/test';
import path from 'node:path';
const root = process.cwd();
const fixture = await readFile('scripts/image-benchmark/browser.ts', 'utf8');
const modelCode = fixture.slice(fixture.indexOf('  model = createPanelModel({'), fixture.indexOf('  const target = document.querySelector')).replace('model =', 'const model =');
const bundle = await build({ stdin: { resolveDir: root, sourcefile: 'sidebar-fixture.ts', loader: 'ts', contents: `
import {mount,unmount,tick} from 'svelte';
import Panel from './src/view/FolderCardPanel.svelte';
import {Menu} from 'obsidian';
// Capture the real condition menu commands in the synthetic host.
window.queryCommands = new Map();
Menu.prototype.addItem = function(configure) {
 const item = {
  setTitle(label) { this.label=label; return this; },
  setIcon() { return this; },
  onClick(run) { window.queryCommands.set(this.label,run); return this; }
 };
 configure(item);
 return this;
};
Menu.prototype.showAtPosition = function() {};
import {createPanelModel} from './src/view/panel-model';
import {getUiStrings} from './src/i18n';
import {DEFAULT_GROUP_SPEC} from './src/card-grouping-settings';
let component;
window.renderSidebar = async (device,width) => {
 if(component) await unmount(component);
 const records=Array.from({length:60},(_,i)=>({path:i+'.md',title:'A long readable card title '+i,fileKind:'markdown',file:{},ctime:1,mtime:1,excerpt:'Preview',previewHtml:'<p>Preview</p>',previewMode:'text',hydrated:true,taskSummary:null}));
 const settings={cardImageMode:'off',cardImageFit:'contain'};
 const cardsGroup=()=>({records,searchMatchCountsByPath:{},sequenceRevision:1,groupRevision:0,extentCount:records.length,groupSegments:[],loading:false,generation:1,hydrationRevision:0,selectedPath:null});
 ${modelCode}
 window.sidebarDrops=[];
 model.mutate(s=>{s.queryEditor={
   language:'en',browse:{id:'root',kind:'group',operator:'and',children:[
    {id:'inner',kind:'group',operator:'or',children:[
      {id:'date',kind:'property',key:'Long property name',operator:'before',value:'2026-04-17'}
    ]}
   ]},folders:['Projects'],tags:['work'],properties:[{key:'status',values:[{kind:'text',value:'reading'}]}],
   count:3,total:60,manualCount:0,canUndo:false,canRedo:false,saving:'saved'
 };});
 model.mutate(s=>{s.projection={...s.projection,taskViewAvailable:true,viewMode:'cards'};});
 model.mutate(s=>{s.nav={...s.nav,projection:{...s.nav.projection,rows:[{id:'folder:',kind:'folder',section:'folders',folderPath:'',parentId:null,level:1,positionInSet:1,setSize:1,expandable:false,expanded:false,disabled:false,semanticState:'none',label:'Vault',fullPath:'',count:60,icon:null,directCount:60,recursiveCount:60,recursiveFolderCount:0,menuTarget:{section:'folders',scope:'item',itemId:''}}]}};s.scope={...s.scope,displayPath:'Very long folder name with 中文 and many more words'};s.nav={...s.nav,layoutMode:'single',visible:false,boxSummaries:[{id:'box-1',name:'Reading',cardCount:3}]};});
 const target=document.querySelector('#mount');target.style.width=width+'px';
 component=mount(Panel,{target,props:{panelModel:model,runtimeDevice:device,
 onViewModeChange:({mode})=>model.mutate(s=>{s.projection={...s.projection,viewMode:mode}}),
 onQueryAction:event=>{if(event.action==='edit')model.mutate(s=>{s.queryEditor={...s.queryEditor,browse:event.tree}})},
 onDropCards:(target,paths)=>window.sidebarDrops.push({target,paths}),
 onToggleNavPane:()=>model.mutate(s=>{s.nav={...s.nav,visible:!s.nav.visible}}),
 onSearchQueryChange:({query})=>model.mutate(s=>{s.search={...s.search,query}}),
 onToolbarAction:({action})=>{if(action==='bulk')model.mutate(s=>{s.bulk={...s.bulk,bulkMode:!s.bulk.bulkMode}})}
 }});window.sidebarModel=model;await tick();await new Promise(requestAnimationFrame);
};` }, bundle:true, write:false, format:'iife', platform:'browser', conditions:['browser'], plugins:[sveltePlugin({compilerOptions:{dev:false}})], alias:{obsidian:path.join(root,'scripts/image-benchmark/obsidian.ts')}, logLevel:'silent' });
const browser=await chromium.launch({headless:true});
const results=[];
try {
 const page=await browser.newPage({viewport:{width:900,height:800},hasTouch:true});
 const client=await page.context().newCDPSession(page);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setContent('<style>body{margin:0;background:#eee}#mount{height:700px;box-sizing:border-box}button{box-sizing:border-box}*{box-sizing:border-box}</style><div id="mount" class="folder-card-view"></div>');
 await page.addStyleTag({content:await readFile('styles.css','utf8')});
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 for(const device of ['phone','tablet']) for(const width of [280,320,360,390,600,768]) {
  await page.evaluate(([device,width])=>window.renderSidebar(device,width),[device,width]);
  assert.deepEqual(errors,[]);
  const initial=await page.evaluate(()=>{
   const root=document.querySelector('#mount'),shell=root.querySelector('.fce-shell'),toolbar=root.querySelector('.fce-header'),scope=root.querySelector('.fce-toolbar-scope');
   const controls=[...toolbar.querySelectorAll('.fce-toolbar-buttons button')];
   const buttons=controls.map(b=>b.getBoundingClientRect());
   return {overflow:shell.scrollWidth>root.clientWidth,toolbarOverflow:toolbar.scrollWidth>root.clientWidth,scopeWidth:scope.getBoundingClientRect().width,
    buttonCount:buttons.length,sameRow:buttons.every(b=>Math.abs(b.top-buttons[0].top)<1),touchTargets:buttons.every((b,i)=>b.width>=(controls[i].matches(".fce-view-mode-option")?28:44)&&b.height>=44),
    ellipsis:getComputedStyle(scope.querySelector('.fce-toolbar-scope-text')).textOverflow};
  });
  assert(!initial.overflow&&!initial.toolbarOverflow,JSON.stringify({device,width,initial}));assert(initial.scopeWidth>0);
  assert(initial.sameRow&&initial.touchTargets,JSON.stringify({device,width,initial}));
  assert.equal(initial.buttonCount,width<320?6:device==='phone'||width<640?7:9);
  if(device==='tablet'&&width>=640) assert.deepEqual(await page.locator('.fce-toolbar-buttons button:not(.fce-view-mode-option)').evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label'))),
   ['Expand navigation','Create note','Sort & group','Bulk actions','Card box','Toggle search']);
  assert.equal(initial.ellipsis,'ellipsis');
  await page.evaluate(()=>{document.body.className='is-phone is-hidden-nav';});
  assert.equal(await page.locator('.fce-header').evaluate(node=>getComputedStyle(node).opacity),'1');
  await page.evaluate(()=>{
   document.documentElement.style.setProperty('--color-blue','#123456');
   window.sidebarModel.mutate(state=>{
    state.appearance={...state.appearance,viewModeColors:{cards:'pink',tasks:'yellow',query:'blue'}};
   });
  });
  for(const mode of ['query','tasks','cards']) {
   const slots=page.locator('.fce-view-mode-option');
   await slots.first().waitFor();
   const boxes=await slots.evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().toJSON()));
   assert.equal(boxes.length,3);
   assert(boxes.every((b,i)=>b.height>=44&&b.width===28&&b.left>=0&&b.right<=width&&(!i||b.left>=boxes[i-1].right)),JSON.stringify({device,width,boxes}));
   const pill=await page.locator('.fce-view-mode-switcher .fce-view-mode-pill.is-active').boundingBox();
   const capsule=await page.locator('.fce-view-mode-switcher').boundingBox();
   assert.equal(capsule.height,22);
   assert.equal(capsule.width,72);
   assert(pill.width<44&&pill.height<44);
   await page.locator('.fce-view-mode-option[data-mode="'+mode+'"]').tap();
   await page.waitForSelector('.fce-view-mode-switcher[data-mode="'+mode+'"]');
   assert(await page.locator(".fce-header").evaluate(node=>node.scrollWidth<=node.clientWidth), JSON.stringify({device,width,mode}));
   assert.deepEqual(await page.locator('.fce-view-mode-switcher').boundingBox(),capsule,JSON.stringify({device,width,mode}));
   assert.equal(await slots.count(),3);
   assert.equal(await page.locator('.fce-toolbar-buttons').evaluate(row=>row.clientHeight),56);
   if(mode==='tasks' && width<640) {
    assert.equal(await page.locator('.fce-toolbar-actions button').count(),width<320?2:width<366?3:4);
   }
   if(mode==='query') {
    assert.equal(await page.locator('.fce-view-mode-pill.is-active').evaluate(node=>getComputedStyle(node).color),'rgb(18, 52, 86)');
    const editor=page.locator('.fce-query-editor');
    const summary=editor.locator('.fce-q-summary');
    assert((await summary.boundingBox()).height>=44);
    await summary.tap();
    await editor.getByRole('button',{name:'Done',exact:true}).tap();
    await editor.locator('.fce-q-group .fce-q-logic button[aria-label="More options"]').tap();
    await page.evaluate(()=>window.queryCommands.get('Add condition')());
    await editor.getByRole('option',{name:'status'}).tap({timeout:2000});
    const condition=editor.locator('.fce-q-condition').last();
    assert(await condition.locator('.fce-q-operator select').evaluate(el=>el===el.ownerDocument.activeElement));
    assert.equal(await editor.getByRole('listbox').count(),0);
    await condition.locator('.fce-q-scalar input').tap();
    await editor.getByRole('option',{name:'reading'}).tap({timeout:2000});
    assert.equal(await page.evaluate(()=>window.sidebarModel.getState().queryEditor.browse.children[0].children[1].values[0].value),'reading');
    assert(await editor.evaluate(node=>[node,...node.querySelectorAll('.fce-q-line')].every(el=>el.scrollWidth<=el.clientWidth+1)),JSON.stringify({device,width,mode}));
   }
  }
  await page.locator('.fce-toolbar-button').first().click();
  await page.waitForSelector('.fce-shell.is-nav-visible');
  assert.equal((await page.locator('.fce-nav-pane').boundingBox()).width,width,'single-pane navigation fills the mobile sidebar');
  assert.equal(await page.locator('.modal').count(),0);
  await page.locator('.fce-nav-header-button').first().click();
  await page.waitForSelector('.fce-shell.is-nav-hidden');
  assert(await page.locator('.fce-card').count()>0);
  const source=await page.locator('.fce-card h4').first().boundingBox();
  const touch=async(type,point)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:point?[{...point,id:1}]:[]});
  await touch('touchStart',{x:source.x+source.width/2,y:source.y+source.height/2});
  await page.waitForSelector('.fce-shell.is-nav-visible');
  const destination=await page.locator('[data-nav-row-id="folder:"]').boundingBox();
  await touch('touchMove',{x:destination.x+destination.width/2,y:destination.y+destination.height/2});
  await touch('touchEnd');
  await page.waitForSelector('.fce-shell.is-nav-hidden');
  assert.equal(await page.evaluate(()=>window.sidebarDrops.length),1);
  await touch('touchStart',{x:source.x+source.width/2,y:source.y+source.height/2});
  await page.waitForSelector('.fce-shell.is-nav-visible');await touch('touchCancel');
  await page.waitForSelector('.fce-shell.is-nav-hidden');
  assert.equal(await page.evaluate(()=>window.sidebarDrops.length),1);
  await page.waitForTimeout(700); // Let the completed gesture's synthetic-click suppression retire.
  await page.getByRole('button',{name:'Toggle search',exact:true}).click();
  await page.locator('.fce-search-input').fill('中文 search');
  // Tablet split-pane resizing updates toolbar presentation without dropping the draft.
  if(device==='tablet') {
   for(const resizedWidth of [700,320,width]) {
    await page.locator('#mount').evaluate((node,w)=>{node.style.width=w+'px'},resizedWidth);
    await page.waitForFunction(w=>!!document.querySelector('.fce-header.is-compact')===(w<640),resizedWidth);
    assert.equal(await page.locator('.fce-search-input').inputValue(),'中文 search');
   }
  }
  await page.evaluate(()=>window.sidebarModel.mutate(s=>{s.bulk={...s.bulk,bulkMode:true}}));
  if(device==='phone'||width<640) {
   await page.getByRole('button',{name:'Exit bulk selection',exact:true}).click();
   await page.waitForSelector('.fce-header:not(.is-bulk-mode)');
   await page.evaluate(()=>window.sidebarModel.mutate(s=>{s.bulk={...s.bulk,bulkMode:true}}));
  }
  assert.equal(await page.locator('.fce-header').evaluate(e=>e.scrollWidth<=e.closest('.fce-shell').clientWidth),true);
  await page.setViewportSize({width:900,height:400});
  await page.waitForTimeout(40);
  const bounds=await page.locator('.fce-shell').boundingBox();assert(bounds.y+bounds.height<=401);
  await page.setViewportSize({width:900,height:800});
  assert.deepEqual(errors,[]);
  results.push({device,width,passed:true});
 }
 await page.addStyleTag({content:'.fce-toolbar-button.clickable-icon { width:26px; height:26px; }'});
 for (const width of [240,260,300,320]) {
  await page.evaluate(w=>window.renderSidebar('desktop',w),width);
  assert(await page.locator('.fce-toolbar-buttons').evaluate(row=>
   row.scrollWidth<=row.clientWidth && row.querySelector('.fce-toolbar-scope').clientWidth>=36
  ),JSON.stringify({width}));
  const switcher=page.locator('.fce-view-mode-switcher');
  const start=await switcher.boundingBox();
  for(const mode of ['tasks','query','cards']) {
   await switcher.locator('.fce-view-mode-option[data-mode="'+mode+'"]').click();
   await page.waitForSelector('.fce-view-mode-switcher[data-mode="'+mode+'"]');
   await switcher.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(animation=>animation.finished)));
   const bounds=await switcher.boundingBox();
   assert.equal(bounds.x,start.x);
   assert.equal(bounds.y,start.y);
  }
 }
 // Simulate host button defaults that should not enlarge the query chip or center collapsed text.
 await page.addStyleTag({content:`
  button.fce-query-summary { height:32px; min-height:28px; border:1px solid; }
  button.fce-q-summary { justify-content:center; text-align:center; }
 `});
 await page.evaluate(()=>window.sidebarModel.mutate(s=>{
  s.projection={...s.projection,queryConditionCount:2};
  s.scope={...s.scope,browseFilterState:{items:[
   {id:'tag',label:'work'},
   {id:'property',label:'Status: Open',property:{name:'Status',value:'Open'}}
  ]}};
 }));
 await page.locator('.fce-query-summary').waitFor();
 const heights=await page.locator('.fce-filter-chip').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));
 assert.equal(heights.length,3);
 assert(heights[0]>0 && heights.every(h=>h===heights[0]),JSON.stringify({heights}));
 const button=page.locator('.fce-view-mode-switcher');
 const options=page.locator('.fce-view-mode-option');
 const slotBounds=()=>options.evaluateAll(items=>items.map(b=>b.getBoundingClientRect().toJSON()));
 const capsule=await button.boundingBox();
 assert.equal(capsule.width,54);
 assert.equal(capsule.height,22);
 const before=await slotBounds();
 assert.deepEqual(before.map(rect=>rect.width),[22,7,7]);
 assert.equal(before[1].left-before[0].right,4);
 assert.equal(before[2].left-before[1].right,4);
 assert.equal(before.length,3);
 for (const index of [1,0,2]) {
  await options.nth(index).hover();
  await page.waitForTimeout(340);
  assert.deepEqual(await slotBounds(),before);
  assert.equal(await button.getAttribute('data-mode'),'cards');
  const pills=await options.locator('.fce-view-mode-pill').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
  assert.equal(pills[0].width,22);
  assert(pills.slice(1).every(pill=>pill.width===pill.height && pill.width<10));
 }
 await options.last().click();
 assert.equal(await button.getAttribute('data-mode'),'query');
 assert.equal(await page.locator('.fce-q-line').count(),0);
 await page.locator('.fce-q-summary').click();
 await page.locator('.fce-q-condition button[aria-label="Done"]').click();
 const alignment=await page.locator('.fce-q-summary').evaluate(node=>{
  const style=getComputedStyle(node);
  return [style.justifyContent,style.textAlign];
 });
 assert.deepEqual(alignment,['flex-start','start']);
 await page.mouse.move(800,700);
 await options.last().focus();
 await page.keyboard.press('ArrowRight');
 await page.keyboard.press('Enter');
 assert.equal(await button.getAttribute('data-mode'),'cards');
 assert.deepEqual(errors,[]);
 const output=process.argv[process.argv.indexOf('--output')+1];
 if(process.argv.includes('--output'))await writeFile(output,JSON.stringify({passed:true,cases:results},null,2)+'\n');
 console.log(JSON.stringify({passed:true,cases:results.length}));
}finally{await browser.close();}

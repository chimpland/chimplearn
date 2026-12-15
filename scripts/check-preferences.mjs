import assert from "node:assert/strict";

/** Extra cases for check-shell-layout. The only accepted writes target these
 * two in-memory records. The shell still rejects every other mutation. */
export async function checkPreferences({page, wait, size, snap, test, click, prompt, draftText, pressTab}) {
	const press = async key => { await page.keyboard.press(key); await wait(); };
	const chord = async (mod, key) => {
		await page.keyboard.down(mod);
		await page.keyboard.press(key);
		await page.keyboard.up(mod);
		await wait();
	};
	const focused = async selector => assert.equal(await page.evaluate(s => document.activeElement.matches(s)
		? true : document.activeElement.outerHTML.slice(0,120),selector),true,"Focus expected on "+selector);
	const fit = async selector => {
		const bounds = await page.$eval(selector, el => {
			const r = el.getBoundingClientRect();
			return [r.left,r.top,innerWidth-r.right,innerHeight-r.bottom,el.clientWidth-el.scrollWidth];
		});
		assert.ok(bounds.every(n=>n>=-1),selector+" outside the window "+bounds);
	};
	const zoom = async px => { await page.evaluate(value => document.documentElement.style.fontSize=value+"px",px); await wait(); };
	const search = '[aria-label="Find a shortcut"]';
	const filter = '[aria-label="Filter models by provider"]';
	const picker = test("model-search");
	const onScreen = async id => { await page.waitForSelector(test(id),{visible:true}); await wait(); };
	await size(1280,820);
	await zoom(16);
	await page.evaluate(()=>{
		localStorage.clear();
		window.fail.clear();
		window.chats = [{id:"demo-0",kind:"teach",title:"Velocity and distance",updatedAt:"2026-01-05T00:00:00.000Z"}];
		window.configured=true;
		window.graphKind=undefined;
		const pin = (provider, thinkingLevel) => ({model:{provider,id:"shared"},thinkingLevel});
		const state = window.prefs = {
			modes:{strong:pin("alpha","low"), cheap:pin("alpha","off"), vision:pin("beta","high")},
			chat:pin("alpha","high"), changes:[], deny:false, partial:false,
		};
		const original = window.fetch;
		window.fetch = async (path,init) => {
			const isSession = path==="/api/chats/demo-0/settings";
			if (init?.method==="PUT" && (path==="/api/settings/models" || isSession)) {
				const body=JSON.parse(init.body);
				state.changes.push({path,body});
				if(state.deny) return Response.json({error:"Choice unavailable. Pick another model."},{status:409});
				if(isSession) state.chat=body;
				else state.modes=body;
				return Response.json({settings:isSession?state.chat:{version:1,models:state.modes}});
			}
			if((init?.method && init.method!=="GET") || window.fail.has(path)) return original(path,init);
			const providers=["alpha","beta"].map(id=>({id,envVar:id.toUpperCase()+"_FIXTURE",label:"Provider "+id,keyPresent:window.configured||state.partial}));
			const model={id:"shared",name:"Shared model",input:["text","image"],supportedLevels:["off","low","high"],reasoning:true,contextWindow:65536,maxTokens:1024,cost:null};
			const models=[{...model,provider:"alpha"},{...model,provider:"beta"},
				{...model,id:"text-only",name:"Writing assistant",input:["text"],provider:"alpha"},
				{...model,id:"zz"+"very-long-id".repeat(7),name:"LongModelTitle".repeat(7),provider:"beta"}];
			const routes={
				"/api/keys":{keys:[],providers},
				"/api/chats/demo-0":{settings:state.chat},
				"/api/settings":{settings:window.configured?{version:1,models:state.modes}:null},
				"/api/settings/prompts":{prober:[],teacher:[],practice:[]},
				"/api/models":{models:window.configured||state.partial?models:[],providers,defaults:null,rolePins:{},
					slots:window.configured?state.modes:{strong:null,cheap:null,vision:null}},
			};
			if(!(path in routes)) return original(path,init);
			window.checks.calls.push(path);
			if(init?.headers?.["x-learnharness-discover-models"]==="1") window.checks.discoveries++;
			return Response.json(routes[path]);
		};
		window.navigate("/");
		window.theme("chimpland-paper");
		window.resetShell();
	});
	await onScreen("stats-model");
	const initial=await page.evaluate(()=>window.prefs);
	const launch = async () => {
		await chord("Meta","k");
		await onScreen("model-search");
		await focused(picker);
	};
	await page.focus(prompt);
	await page.keyboard.type("Keep 12");
	await press("ArrowLeft");
	await launch();
	await page.keyboard.type("shared");
	assert.equal(await page.$$eval('[role="option"][aria-selected="true"]',items=>items.map(n=>n.querySelector(".pref-model-origin strong").textContent).join()),"alpha");
	await press("ArrowDown");
	assert.ok(await page.$eval(picker,el=>document.getElementById(el.getAttribute("aria-activedescendant")).matches("[data-highlighted]")));
	await snap("preferences-models");
	await pressTab(filter,true);
	await page.select(filter,"beta");
	await wait();
	assert.equal(await page.$eval(picker,el=>el.value),"shared");
	assert.equal(await page.$$eval('[role="option"]',nodes=>nodes.length),1);
	await pressTab(picker);
	await press("Escape");
	await focused(prompt);
	await page.keyboard.type("X");
	assert.equal(await draftText(),"Keep 1X2");

	await launch();
	await page.evaluate(()=>window.prefs.deny=true);
	await page.select(filter,"beta");
	await page.focus(picker);
	await page.keyboard.type("shared");
	await press("Enter");
	await onScreen("model-menu");
	assert.match(await page.$eval(test("model-menu")+" [role=alert]",el=>el.textContent),/Choice unavailable/);
	assert.deepEqual(await page.evaluate(()=>window.prefs.modes),initial.modes);
	await snap("preferences-model-rejected");
	await page.evaluate(()=>window.prefs.deny=false);
	await press("Enter");
	await focused(prompt);
	await page.keyboard.type("Y");
	assert.equal(await draftText(),"Keep 1XY2");
	const changed={...initial.modes,strong:{...initial.modes.strong,model:{provider:"beta",id:"shared"}}};
	assert.deepEqual(await page.evaluate(()=>window.prefs.changes),Array(2).fill({path:"/api/settings/models",body:changed}));
	assert.match(await page.$eval(test("stats-model"),el=>el.textContent),/beta/);
	await page.evaluate(()=>window.fail.add("/api/models"));
	await launch();
	await snap("preferences-model-retry");
	await page.evaluate(()=>window.fail.clear());
	await page.click(test("model-menu")+" [role=alert] button");
	await wait();
	await focused(picker);
	assert.equal(await page.$(test("model-menu")+" [role=alert]"),null);
	await press("Escape");
	await focused(prompt);
	await page.evaluate(()=>window.fail.add("/api/keys"));
	await click("settings-entry");
	await onScreen("retry-providers");
	await pressTab(test("settings-close"));
	await pressTab(test("settings-nav-keys"));
	await press("ArrowDown"); await focused(test("settings-nav-agent"));
	await press("ArrowUp"); await focused(test("settings-nav-keys"));
	await size(320,568);
	await focused(".settings-jump");
	await size(1280,820);
	await focused(test("settings-nav-keys"));
	await snap("preferences-provider-retry");
	await page.evaluate(()=>window.fail.clear());
	await click("retry-providers");
	await onScreen("add-provider");
	await focused(test("settings-content"));
	await click("add-provider");
	await onScreen("provider-search");
	await page.keyboard.type("beta");
	await press("ArrowDown");
	await snap("preferences-provider-search");
	await press("Escape");
	await focused(test("add-provider"));
	for(const id of ["keys","agent","appearance"]){
		await click("settings-nav-"+id);
		await page.waitForSelector(".pref-links button");
		assert.equal(await page.$eval(test("settings-content"),node=>node.scrollTop),0);
		for(const button of await page.$$(".pref-links button")){
			await button.focus(); await press("Enter");
			assert.equal(await page.evaluate(()=>document.activeElement.closest("[data-testid]")?.dataset.testid.startsWith("group-") ||
				document.activeElement.dataset.testid?.startsWith("row-")),true,"Jump link failed in "+id);
		}
		await snap("preferences-end-"+id);
	}
	await click("font-trigger");
	await onScreen("font-search");
	await page.keyboard.type("Offline family");
	await press("ArrowDown");
	await snap("preferences-fonts");
	await press("Escape");
	await focused(test("font-trigger"));
	await click("settings-nav-agent");
	await click("slot-model-vision");
	await onScreen("model-search");
	assert.equal(await page.$(test("model-option-text-only")),null);
	await snap("preferences-vision");
	await press("Escape");
	await focused(test("slot-model-vision"));

	await click("settings-nav-keyboard");
	await page.focus(search);
	await page.keyboard.type("cmd+k");
	await onScreen("kbd-rebind-open-model-picker");
	await snap("preferences-keyboard");
	await click("kbd-rebind-open-model-picker");
	await press("Escape");
	await focused(test("kbd-rebind-open-model-picker"));
	await page.focus(search); await press("Escape");
	assert.equal(await page.$eval(search,n=>n.value),"");
	await click("kbd-rebind-open-model-picker");
	await chord("Alt","k");
	await onScreen("kbd-reset-open-model-picker");
	await focused(test("kbd-rebind-open-model-picker"));
	await press("Escape");
	await focused(test("settings-entry"));
	await press("?");
	await onScreen("cheat-sheet");
	await focused(search);
	assert.equal(await page.$eval(search,el=>el.value),"");
	await pressTab('[aria-label="Close shortcuts"]');
	await pressTab(search);
	await page.keyboard.type("alt+k");
	assert.match(await page.$eval(".pref-pages",el=>el.textContent),/Model selector/);
	await snap("preferences-bindings");
	await press("Escape");
	await focused(search);
	await page.keyboard.type("f6");
	assert.match(await page.$eval(".pref-pages",el=>el.textContent),/F6/);
	await press("Escape");
	await press("Escape");
	await focused(test("settings-entry"));
	await page.focus(prompt);
	await chord("Alt","k");
	await onScreen("model-search");
	await press("Escape");
	await focused(prompt);
	await click("settings-entry");
	await click("settings-nav-keyboard");
	await click("kbd-reset-open-model-picker");
	await focused(test("kbd-rebind-open-model-picker"));
	assert.equal(await page.$(test("kbd-reset-open-model-picker")),null);
	await page.focus(search);
	await page.keyboard.type("cmd+k");
	await click("kbd-rebind-open-model-picker");
	await chord("Alt","k");
	await focused(search);
	await press("Escape");
	await click("kbd-reset-all");
	await focused(search);
	await press("Escape");
	await page.focus(prompt);
	await launch();
	await press("Escape");
	assert.equal(await draftText(),"Keep 1XY2");

	// An unavailable defaults record cannot be treated as a fresh profile.
	await page.evaluate(()=>{ window.fail.add("/api/settings"); window.resetShell(); });
	await onScreen("stats-model");
	await page.focus(prompt);
	await chord("Meta","k");
	await page.waitForSelector(test("model-menu")+" [role=alert]");
	assert.equal(await page.$(picker),null);
	await page.evaluate(()=>window.fail.clear());
	await page.click(test("model-menu")+" [role=alert] button");
	await onScreen("model-search");
	await focused(picker);
	assert.deepEqual(await page.evaluate(()=>window.prefs.modes),changed);
	await press("Escape");
	await focused(prompt);

	// The session picker must never write to the defaults. Its read can
	// fail independently. Keep a selection in an actual text field.
	await page.evaluate(()=>{
		window.fail.add("/api/chats/demo-0");window.navigate("/model-check");
		window.theme("chimpland");window.resetShell();
	});
	const notes='textarea[aria-label="Session notes"]';
	await page.waitForSelector(notes);
	await page.focus(notes);
	await page.$eval(notes,node=>node.setSelectionRange(5,7,"backward"));
	await chord("Meta","k");
	await page.waitForSelector(test("model-menu")+" [role=alert]");
	assert.equal(await page.$(picker),null);
	await snap("preferences-choice-retry");
	await pressTab(test("model-menu")+" .pref-read-error button");
	await press("Enter");
	await focused(test("model-menu"));
	await pressTab(test("model-menu")+" .pref-read-error button");
	await page.evaluate(()=>window.fail.clear());
	await press("Enter");
	await onScreen("model-search");
	await focused(picker);
	assert.match(await page.$eval(".pref-model-scope",el=>el.textContent),/This session/);
	await page.keyboard.type("beta shared");
	await press("ArrowDown");
	await snap("preferences-session-model");
	await press("Enter");
	await focused(notes);
	await page.keyboard.type("XY");
	assert.equal(await page.$eval(notes,node=>node.value),"Test XY");
	const chat={...initial.chat,model:{provider:"beta",id:"shared"}};
	assert.deepEqual(await page.evaluate(()=>window.prefs.changes.slice(2)),[{path:"/api/chats/demo-0/settings",body:chat}]);
	assert.deepEqual(await page.evaluate(()=>window.prefs.modes),changed);
	await click("stats-thinking");
	await press("Home");
	await focused(test("thinking-option-off"));
	await press("Escape");
	await focused(test("stats-thinking"));

	await click("settings-entry");
	await onScreen("add-provider");
	await snap("preferences-dark");
	for(const [w,h] of [[320,568],[640,360]]){
		await size(w,h);
		await zoom(32);
		for(const id of ["keys","agent","appearance","graph","keyboard","general","core-plugins","plugins"]){
			await page.select(".settings-jump",id); await wait();
			await fit(test("settings-content"));
			const overflow=await page.$eval(test("settings-content"),el=>[...el.querySelectorAll("button,input,select,a,textarea")].filter(n=>{
				if(!n.offsetWidth) return false;
				const r=n.getBoundingClientRect(),c=el.getBoundingClientRect();
				return r.left<c.left-1 || r.right>c.right+1 || n.scrollWidth>n.clientWidth+1;
			}).map(n=>n.dataset.testid||n.textContent.slice(0,40)));
			assert.deepEqual(overflow,[],id+" controls overflow at "+w);
			if(w===320) await snap("preferences-large-"+id);
			if(id==="agent"){
				await page.focus(test("slot-model-strong")); await press("Enter");
				await onScreen("model-search");
				await fit(test("slot-model-menu-strong"));
				await press("ArrowUp");
				await snap("preferences-long-"+w);
				const before = await page.$eval(test("model-list"),node=>node.scrollTop);
				await press("PageDown");
				assert.ok(await page.$eval(test("model-list"),node=>node.scrollTop)>before);
				await snap("preferences-detail-"+w);
				await press("Escape");
				await focused(test("slot-model-strong"));
			}
		}
	}
	await press("Escape");
	await zoom(16);
	await size(1180,750);
	await page.evaluate(()=>{
		localStorage.clear();window.fail.add("/api/keys");window.chats=[];window.configured=false;
		window.navigate("/");window.resetShell();
	});
	await page.waitForSelector(".voice-setup");
	assert.equal(await page.$("[role=dialog]"),null);
	await click("stats-model");
	await page.waitForSelector(".pref-provider-link");
	await page.click(".pref-provider-link");
	await onScreen("retry-providers");
	await press("Escape");
	await focused(test("stats-model"));
	await page.focus(prompt); await page.keyboard.type("Keep this problem"); await press("Enter");
	await onScreen("retry-providers");
	await snap("preferences-setup-failure");
	assert.equal(await page.$eval(test("setup-key-provider"),el=>el.disabled),true);
	await page.evaluate(()=>window.fail.clear());
	await click("retry-providers");
	await page.waitForSelector(test("setup-key-provider")+":enabled");
	await focused(".pref-setup-body");
	await pressTab(test("setup-key-provider"));
	await press("Enter");
	await onScreen("provider-search");
	await page.keyboard.type("alpha");
	await press("Enter");
	await onScreen("setup-key-input");
	// A successful provider choice intentionally moves into the empty field.
	await focused(test("setup-key-input"));
	assert.equal(await page.$eval(test("setup-key-input"),n=>n.value),"");
	await snap("preferences-setup");
	await size(320,568); await zoom(32);
	await focused(test("setup-key-input"));
	assert.ok(await page.$eval(test("setup-key-input"),node=>{
		const r=node.getBoundingClientRect(),body=node.closest(".pref-setup-body").getBoundingClientRect();
		return r.top>=body.top && r.bottom<=body.bottom;
	}),"Focused provider field was lost when resizing");
	await fit(".pref-setup-body");
	await snap("preferences-setup-large");
	await press("Escape");
	assert.equal(await draftText(),"Keep this problem");
	await page.evaluate(()=>{window.prefs.partial=true;window.resetShell();});
	await page.waitForSelector(".voice-setup");
	await wait();
	await page.focus(prompt);
	await page.keyboard.type("Select a tier");
	await press("Enter");
	await onScreen("setup-trigger-strong");
	await page.focus(test("setup-trigger-strong"));
	await press("Enter");
	await onScreen("model-search");
	await fit(test("setup-menu-strong"));
	await snap("preferences-setup-choices");
	await page.keyboard.type("alpha shared");
	await press("Enter");
	await focused(test("setup-trigger-strong"));
	assert.match(await page.$eval(test("setup-trigger-strong"),n=>n.textContent),/alpha/);
	assert.ok(await page.$eval(test("setup-save"),n=>n.disabled));
	await zoom(16); await size(1120,760);
	await snap("preferences-setup-models");
	await press("Escape");
	// Use the real confirmation frames with synthetic names. No confirmation
	// is accepted. Even with the title wrapped, Cancel must be reachable.
	await size(320,568); await zoom(32);
	await page.evaluate(()=>window.navigate("/confirmation-check"));
	await onScreen("open-session");
	for(const [name, cancel, option] of [
		["session","delete-cancel","delete-traces-checkbox"],["folder","delete-cancel","delete-traces-checkbox"],
		["node","node-delete-cancel"],["source","source-delete-cancel","delete-source-sessions"],["abort","abort-turn-cancel"],
	]){
		await click("open-"+name);
		await onScreen(cancel);
		await fit("[data-pref-confirm]");
		if(name==="session"||name==="abort") await snap("preferences-confirm-"+name);
		if(option){
			await pressTab(test(option));
			await fit(test(option));
			assert.equal(await page.$eval(test(option),el=>el.checked),false);
		}
		await pressTab(test(cancel));
		await fit(test(cancel));
		if(name==="source"||name==="folder") await snap("preferences-cancel-"+name);
		await press("Enter");
		await focused(test("open-"+name));
		assert.equal(await page.$('[role="dialog"]'),null);
	}
	await click("open-preview");
	await onScreen("prompt-segment-dialog");
	await fit(test("prompt-segment-dialog"));
	const field = '[aria-label="Override Markdown"]';
	await focused(field);
	await page.keyboard.type("Keep this draft");
	const draft = await page.$eval(field,el=>el.value);
	await press("Escape");
	assert.equal(await page.evaluate(()=>document.activeElement.textContent),"Keep editing");
	await fit(test("prompt-segment-dialog")+" footer button");
	await snap("preferences-keep-editing");
	await press("Enter");
	await focused(field);
	assert.equal(await page.$eval(field,el=>el.value),draft);
	await pressTab(test("prompt-segment-dialog")+" footer button");
	await fit(test("prompt-segment-dialog")+" footer button");
	await press("Escape");
	await press("Tab");
	assert.equal(await page.evaluate(()=>document.activeElement.textContent),"Discard changes");
	await press("Enter");
	await focused(test("open-preview"));
	assert.equal(await page.$('[role="dialog"]'),null);
	assert.equal(await page.evaluate(()=>window.prefs.changes.length),3);
	assert.deepEqual(await page.evaluate(()=>window.checks.devices),[]);
	console.log("Preferences passed. Model scope, saved choices, provider recovery, binding search, focus, draft selection, setup, long text and both themes.");
}

import assert from "node:assert/strict";

export async function checkDiagrams({page, wait, size, snap}) {
	const show = async (path,theme,px) => {
		await page.evaluate(({path,theme,px})=>{
			window.configured=true;
			window.fail.clear();
			window.navigate(path);
			window.theme(theme);
			window.resetShell();
			document.documentElement.style.fontSize=px+"px";
		},{path,theme,px});
		await wait();
	};
	const shown = selector=>page.waitForSelector(selector,{visible:true});
	const hidden = selector=>page.waitForSelector(selector,{hidden:true});
	const active = selector=>page.waitForFunction(s=>document.activeElement.matches(s),{},selector);
	const popup = ".field-plan";
	for (const [w,h,theme,px] of [[1380,820,"chimpland-paper",16],[375,680,"chimpland",20],[320,568,"chimpland-paper",32]]) {
		await size(w,h);
		await show("/diagram-check",theme,px);
		const chip = '[data-testid="plan-chip"]';
		await shown(chip);
		await snap("plan-entry-"+w);
		assert.ok(await page.$eval(chip,el=>{
			const chip=el.getBoundingClientRect(), bar=el.closest("header").getBoundingClientRect();
			const rail=el.closest("[data-top-bar-flow]").getBoundingClientRect();
			return chip.left>=bar.left && chip.right<=Math.min(innerWidth,bar.right,rail.width ? rail.right : bar.right);
		}),"Plan is off the visible title bar at "+w);
		await page.focus(chip);
		await page.keyboard.press("Enter");
		await shown(popup);
		await page.waitForFunction(()=>document.querySelector("[data-plan-viewport] > div")?.style.opacity==="1");
		await wait();
		await snap("plan-"+w);
		const viewport = "[data-plan-viewport]";
		const graph = viewport+' svg[aria-label="Plan diagram"]';
		await shown(graph);
		await active(viewport);
		// This is the live graph, not the frozen transcript snapshot. Fit
		// uses the whole page on every opening, even in a narrow window.
		const checkFit = async () => {
			await wait();
			await page.$eval(viewport+" > div",el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)).then(()=>true));
			assert.ok(await page.$eval(viewport,el=>{
				const box=el.getBoundingClientRect(), frame=el.closest(".field-plan").getBoundingClientRect();
				return Math.abs(box.width-frame.width)<2 && Math.abs(box.height-frame.height)<2 &&
					[...el.querySelectorAll("[data-status]")].every(n=>{
						const r=n.getBoundingClientRect();
						const tools=el.querySelector('[aria-label="Zoom in"]').getBoundingClientRect();
						return r.width>0 && r.height>0 && r.left>=box.left && r.right<=box.right && r.top>=box.top && r.bottom<=tools.top;
					});
			}),"Plan graph or its nodes did not fit at "+w);
		};
		await checkFit();
		assert.equal(await page.$$eval(graph+" [data-status]",els=>els.length),7);
		assert.equal(await page.$$eval(graph+" path[marker-end]",els=>els.length),7);
		assert.match(await page.$eval(graph+' [data-status="current"]',el=>el.textContent),/Average velocity/);
		assert.equal(await page.$eval('[data-testid="plan-block-full"] [data-testid="plan-node-velocity"]',el=>el.dataset.status),"upcoming");
		assert.equal(await page.$eval('[data-margin-plan] [data-testid="plan-node-velocity"]',el=>el.dataset.status),"current");
		const read = () => page.$eval("[data-plan-viewport] > div",el=>el.style.transform);
		const centered = await read();
		if (w===1380) {
			await size(530,640);
			await checkFit();
			await size(w,h);
			await checkFit();
		}
		await page.click("[aria-label='Zoom in']");
		assert.notEqual(await read(),centered);
		await page.focus(viewport);
		const zoomed = await read();
		await page.keyboard.press("ArrowRight");
		assert.notEqual(await read(),zoomed);
		await wait();
		await snap("plan-zoomed-"+w);
		await page.click("[aria-label='Fit plan to screen']");
		await checkFit();
		assert.equal(await read(),centered);
		await page.focus(viewport);
		await page.keyboard.press("Tab");
		await active('a[href="#first-passage"]');
		await page.keyboard.press("Enter");
		await hidden(popup);
		assert.equal(await page.$eval("output",el=>el.textContent),"#first-passage");
		for (const opener of ['[data-testid="plan-block-full"]','[data-margin-plan]']) {
			await page.focus(opener);
			await page.keyboard.press("Enter");
			await shown(graph);
			await page.waitForFunction(()=>document.querySelector("[data-plan-viewport] > div")?.style.opacity==="1");
			await checkFit();
			await page.keyboard.press("Escape");
			await hidden(popup);
			await active(opener);
		}
		await page.evaluate(()=>window.emptyPlan=true);
		if (w===320) {
			// Pointer activation deliberately blurs the chip. Keyboard activation
			// transfers focus to the empty page's return button.
			await page.focus(chip);
			await page.keyboard.press("Enter");
			await active(".plan-blank button");
		} else await page.click(chip);
		await shown(".plan-blank");
		await snap("plan-empty-"+w);
		if (w===320) {
			await size(w,310);
			await page.hover(".plan-blank");
			await page.mouse.wheel({deltaY:380});
			await page.waitForFunction(()=>document.querySelector(".plan-blank").scrollTop>0);
			assert.ok(await page.$eval(".plan-blank",el=>el.getBoundingClientRect().top>=document.querySelector("[data-page-surface-corner-close]").getBoundingClientRect().bottom));
			await snap("plan-empty-short");
			await page.keyboard.press("Enter");
		} else await page.keyboard.press("Escape");
		await hidden(popup);
		await page.evaluate(()=>window.emptyPlan=false);
	}
	const search = 'input[aria-label="Search nodes"]';
	const toggle = '.voice-view-toggle[aria-label="Knowledge graph"]';
	const folder = '[data-testid="graph-folder-filter"]';
	const card = ".knowledge-card";
	const openGraph = async (kind,w,h,px,theme)=>{
		await size(w,h);
		await page.evaluate(value=>{window.graphKind=value;localStorage.clear();},kind);
		await show("/",theme,px);
		await shown(toggle);
		await page.click(toggle);
		await shown(".knowledge-page");
		await wait();
	};
	const organization = await page.evaluate(()=>{
		const original = window.organization;
		window.organization = {version:1,folders:[{id:"motion",name:"Motion and momentum at variable speeds",parentId:null,
			createdAt:"2026-01-05T00:00:00.000Z"}],placements:{"demo-0":{folderId:"motion"}}};
		return original;
	});
	for (const [w,h,px,theme] of [[1380,820,16,"chimpland-paper"],[720,680,20,"chimpland"],[375,680,16,"chimpland-paper"],[320,568,32,"chimpland"],[640,360,24,"chimpland-paper"]]) {
		await openGraph("linked",w,h,px,theme);
		await shown(".knowledge-sheet canvas");
		await wait();
		await snap("knowledge-"+w);
		const issues=await page.evaluate(()=>{
			const issues=[];
			const root=document.querySelector(".knowledge-page");
			if (root.scrollWidth>root.clientWidth+1 || document.documentElement.scrollWidth>innerWidth+1 || scrollY) issues.push("document bounds");
			const labels = [...document.querySelectorAll(".voice-view-toggle span")].filter(el=>el.offsetWidth);
			if (labels.length!==1) issues.push(["workspace return labels",labels.map(el=>el.textContent)]);
			const canvas = root.querySelector("canvas").getBoundingClientRect();
			if (canvas.width<100 || canvas.height<100) issues.push(["graph area",canvas.toJSON()]);
			for(const el of document.querySelectorAll(".knowledge-tools button, .voice-view-toggle, [data-graph-right-chrome] button, [data-graph-right-chrome] input:not([type=file])")){
				const r=el.getBoundingClientRect();
				if (!r.width) continue;
				if (r.left<0 || r.right>innerWidth+1 || r.top<0 || r.bottom>innerHeight+1 || !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
					issues.push([el.outerHTML.slice(0,80),r.toJSON()]);
			}
			return issues;
		});
		assert.deepEqual(issues,[],"Knowledge graph "+w+" "+JSON.stringify(issues));
		for(const name of ["Zoom in","Zoom out","Fit visible nodes"]) await page.click('.knowledge-tools [aria-label="'+name+'"]');
		const menu = async (anchor, target, key) => {
			await page.focus(anchor);
			await page.keyboard.press("Enter");
			await shown(target);
			await page.keyboard.press(key);
			await active(target);
			const rect = await page.$eval(target,el=>{
				const pop = el.closest("[role=menu], [data-graph-settings], [data-testid=graph-folder-filter-panel]");
				const r = pop.getBoundingClientRect();
				return [r.left,r.top,r.right,r.bottom,pop.scrollWidth-pop.clientWidth];
			});
			assert.ok(rect[0]>=-1 && rect[1]>=-1 && rect[2]<=w+1 && rect[3]<=h+1 && rect[4]<=1,anchor+" "+w+" "+JSON.stringify(rect));
			if(w===320) await snap(target.includes("menuitem")?"knowledge-import":"knowledge-settings");
			await page.keyboard.press("Escape");
			await hidden(target);
			await active(anchor);
		};
		await menu('[aria-label="Graph display settings"]','[data-graph-settings] input[aria-label="Node size"]',"Tab");
		await menu('[data-testid="import-notes"]','[role="menuitem"]',"ArrowDown");
		// A covered filter still accepts programmatic focus. Exercise the
		// pointer target as well, before and after a long label appears.
		await page.click(folder);
		await shown('[data-testid="graph-folder-filter-panel"]');
		await page.click('[data-testid="graph-folder-option-motion"] input');
		await page.keyboard.press("Escape");
		await active(folder);
		assert.ok(await page.$eval(folder,el=>{
			const box = el.getBoundingClientRect();
			return el.dataset.active==="true" && box.right<=innerWidth+1 &&
				box.left>=document.querySelector(".voice-view-toggle").getBoundingClientRect().right &&
				el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
		}),"selected folder overlaps graph controls "+w);
		await page.keyboard.press("Enter");
		await shown('[data-testid="graph-folder-filter-panel"]');
		assert.ok(await page.$eval('[data-testid="graph-folder-filter-panel"]',el=>{
			const r=el.getBoundingClientRect();
			return r.left>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1;
		}),"folder panel outside graph "+w);
		await page.click('[data-testid="graph-folder-filter-clear"]');
		await page.keyboard.press("Escape");
		await hidden('[data-testid="graph-folder-filter-panel"]');
		const compact=await page.$eval(".knowledge-toggle",el=>!!el.offsetWidth);
		if (compact) {
			await page.focus(".knowledge-toggle");
			await page.keyboard.press("Enter");
			await shown(".knowledge-index");
			await active(".knowledge-topic");
			await snap("knowledge-index-"+w);
		}
		await page.focus(".knowledge-index li:first-child button");
		for (let n=0;n<3;n++) await page.keyboard.press("ArrowDown");
		await active(".knowledge-index li:nth-child(4) button");
		assert.deepEqual(await page.$$eval(".knowledge-topic",els=>els.filter(el=>el.tabIndex===0).map(el=>el.textContent)),["Average velocity"]);
		await page.keyboard.press("Enter");
		await shown(card);
		await active(card);
		await snap("knowledge-card-"+w);
		assert.match(await page.$eval(card,el=>el.textContent),/Builds onDisplacementElapsed timeLeads toSlope/);
		assert.match(await page.$eval(card+" a",el=>el.getAttribute("href")),/demo-0/);
		await page.keyboard.press("Tab");
		await active(".knowledge-close");
		await page.keyboard.press("Tab");
		await active(".knowledge-links button");
		await page.keyboard.press("Enter");
		await shown('.knowledge-card[aria-label="Displacement"]');
		await page.keyboard.press("Escape");
		await hidden(card);
		await page.focus(search);
		await page.keyboard.type("no matching topic");
		await shown(".knowledge-index [role=status]");
		await snap("knowledge-no-result-"+w);
		await page.keyboard.press("Escape");
		assert.equal(await page.$eval(search,el=>el.value),"");
		await page.keyboard.type("average velocity");
		await page.waitForFunction(()=>document.querySelectorAll(".knowledge-topic").length===1);
		await page.keyboard.press("Enter");
		await shown('.knowledge-card[aria-label="Average velocity"]');
		assert.equal(await page.$(".knowledge-links"),null,"hidden nodes leaked through a connection");
		await page.click(".knowledge-card .knowledge-clear");
		await shown(".knowledge-links");
		await active(card);
		await page.click(".knowledge-close");
		await active(search);
		await page.click('.voice-view-toggle[aria-label="Voice workspace"]');
		await shown(".voice-home");
	}
	await page.evaluate(value=>{window.organization=value;},organization);
	await openGraph("empty",375,680,20,"chimpland-paper");
	await shown(".knowledge-blank button");
	assert.equal(await page.$(search),null);
	await snap("knowledge-empty");
	await page.click(".knowledge-blank button");
	await shown(".voice-home");
	await page.evaluate(()=>window.fail.add("/api/graph"));
	await page.click(toggle);
	await shown(".knowledge-blank[role=status]");
	await snap("knowledge-offline");
	await page.evaluate(()=>{window.graphKind="linked";window.fail.clear();});
	await page.click(".knowledge-blank button");
	await shown(".knowledge-sheet canvas");
	await page.focus(search);
	await page.keyboard.type("average velocity");
	await page.keyboard.press("Enter");
	await shown(card+" a");
	await page.focus(card+" a");
	await page.keyboard.press("Enter");
	await shown('[data-testid="opened-session"]');
	assert.match(await page.$eval('[data-testid="opened-session"]',el=>el.textContent),/\/chat\/demo-0/);
	console.log("Lesson plan and knowledge graph passed. Full canvas, keyboard, links, zoom, search, empty data and retry.");
}

// Full synthetic Chimplearn shell. Local bundled assets, intercepted APIs, no server or device.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import puppeteer from "puppeteer-core";
import { checkDiagrams } from "./check-study-diagrams.mjs";

const root = resolve(import.meta.dirname, "..");
const read = file => readFileSync(join(root, file), "utf8");
const embed = name => "url(data:font/" + name.split(".").at(-1) + ";base64," + readFileSync(join(root, name)).toString("base64") + ")";
const globals = read("app/globals.css").replace('@import "tailwindcss";', '@import "tailwindcss" source(none); @source "../components";');
const compiled = await postcss([tailwind({base: root})]).process(globals, {from: join(root, "app/globals.css")});
const styles = [
	read("node_modules/katex/dist/katex.min.css").replace(/url\((fonts\/KaTeX_[\w-]+\.woff2)\)/g, (_, file) => embed("node_modules/katex/dist/" + file)),
	compiled.css, read("app/voice.css"), ...["study","review","learning-map","physics-lab","teach-back"].map(file => read("components/study/"+file+".css")), read("app/chimpland.css"), read("app/preferences.css"), read("components/study/diagrams.css"), read("app/lesson.css"), read("app/answer.css"), read("app/tutorial.css"),
].join("\n").replace(/url\(["']?(\/fonts\/[\w.-]+)["']?\)/g, (_, file) => embed("public" + file));

const icon = "data:image/png;base64," + readFileSync(join(root,"public/chimplearn.png")).toString("base64");
const {outputFiles} = await build({
	stdin: {resolveDir:root,loader:"tsx",contents:String.raw`
		import {createRoot} from "react-dom/client";
		import {AppShell, SidebarProvider} from "./components/sidebar";
		import {ActivityProvider} from "./components/activity-dock";
		import {AppearanceProvider} from "./components/settings/appearance";
		import {Home} from "./components/home";
		import {DiagramFixture,graphFixture} from "./scripts/diagram-fixture.jsx";
		import {NewSession} from "./components/new-session";
		import {SampleLesson} from "./components/sample-lesson";
		import {Confirmations} from "./scripts/confirmation-fixture";
		import {ModelControl} from "./components/model-picker";
		import {usePathname} from "next/navigation";
		import {resolveTheme} from "./src/core/themes";
		import {ServerEventsProvider} from "./components/server-events";
		import {useSettingsDialog} from "./components/settings/settings-dialog";
		import {useState} from "react";
		const checks = window.checks = {calls:[], navigation:[], devices:[], writes:[], discoveries:0};
		const fail = window.fail = new Set();
		const titles = ["Speed and velocity","What happens to the direction of momentum after an elastic collision on a level surface?".repeat(3),"A".repeat(140)];
		window.chats = titles.map((title,i)=>({id:"demo-"+i,title,kind:i===2?"practice":"teach",updatedAt:new Date(Date.now()-(i+1)*86400000).toISOString()}));
		window.organization = {version:1, folders:[], placements:{}};
		const nodes = [{id:"velocity",name:"Velocity",statement:"Velocity has direction.",
					aliases:[],state:"new",createdAt:"2026-01-05T00:00:00.000Z",provenance:[{chatId:"demo-0",messageId:"first"}]}];
		const model = {id:"example",provider:"fixture"};
		const pin = {model,thinkingLevel:"off"};
		window.lh = {platform:"darwin",getUpdateState:async()=>({status:"disabled",revision:1}),expandWindow:()=>{}};
		window.lhVoice = {start:()=>checks.devices.push("microphone"),readPage:()=>checks.devices.push("scan"),
			studyProgress:async update=>{if(update!==undefined)checks.writes.push("study-progress");return null;},
			values:async (scope,rows)=>{if(scope.includes("sample"))checks.calls.push("sample-values");return rows??null;},
			listen:()=>()=>{}};
		Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async ()=>{checks.devices.push("media");throw new Error("media unavailable");}}});
		window.fetch = async (path,init) => {
			checks.calls.push(path);
			if (init?.headers?.["x-learnharness-discover-models"]==="1") checks.discoveries++;
			if (init?.method && init.method!=="GET") {checks.writes.push(path);throw Error("unexpected write");}
			if (fail.has(path)) return Response.json({error:"Simulated read failure"},{status:503});
			const config = window.configured;
			const routes = {
				"/api/chats":{chats:window.chats},
				"/api/keys":{keys:[],providers:[]},
				"/api/custom-provider":{configured:false},
				"/api/settings":{settings: config ? {version:1,models:{strong:pin,cheap:pin,vision:pin}} : null},
				"/api/models":{models:config?[{...model,name:"Local fixture",input:["text","image"],reasoning:false,supportedLevels:["off"],cost:null,contextWindow:65536,maxTokens:1024}]:[],providers:config?[{id:"fixture",keyPresent:true,envVar:""}]:[],
					defaults:config?pin:null,rolePins:{},slots:config?{strong:pin,cheap:pin,vision:pin}:{strong:null,cheap:null,vision:null}},
				"/api/graph":window.graphKind ? graphFixture(window.graphKind) : {nodes,propositions:nodes,logicalEdges:[],edges:[],impLinks:[],clusters:[],
					positions:{velocity:{x:0,y:0}},nodeSessions:{velocity:["demo-0"]},
					chains:[],sessions:{"demo-0":titles[0]},fileSources:{}},
				"/api/graph/costs":{runs:[]},"/api/graph/status":{runs:[]},
				"/api/graph/sources":{sources:[],organization:window.organization}, "/api/activity":{}, "/api/themes":{}, "/api/study":{cards:[]},
			};
			return path in routes ? Response.json(routes[path]) : Response.json({error:"Unavailable"},{status:503});
		};
		function Controls(){
			window.settings = useSettingsDialog().open;
			const path = usePathname();
			if(path==="/confirmation-check") return <Confirmations/>;
			if(path==="/model-check") return <main><textarea aria-label="Session notes" defaultValue="Test 12"/><ModelControl chatId="demo-0"/></main>;
			if(path==="/diagram-check") return <DiagramFixture/>;
			if(path==="/chat/sample/banana") return <SampleLesson/>;
			if(path==="/chat/new") return <NewSession initialConfigured={window.configured}
				mode={window.path.endsWith("?mode=practice") ? "practice" : "teach"}/>;
			if(path.startsWith("/chat/")) return <main data-testid="opened-session">{path}</main>;
			return <Home initialConfigured={window.configured}/>;
		}
		function Fixture(){
			const [theme,change] = useState("chimpland-paper");
			const [path,navigate] = useState("/");
			const [profile,remount] = useState(0);
			window.resetShell=()=>remount(n=>n+1);
			window.path=path;
			window.navigate=navigate;
			window.theme = change;
			return <AppearanceProvider key={theme+profile} initialAppearance={{theme,compactSessionList:!!window.compact}} initialTheme={resolveTheme(theme)} defaultTheme={theme}>
				<SidebarProvider><ActivityProvider><AppShell><Controls/></AppShell></ActivityProvider></SidebarProvider>
			</AppearanceProvider>;
		}
		window.configured=true;
		createRoot(document.getElementById("fixture")).render(<ServerEventsProvider connect={()=>({onOpen(){},onEvent(){},close(){}})}><Fixture/></ServerEventsProvider>);
	`},
	plugins:[{name:"offline-router",setup(b){
		b.onResolve({filter:/^(next\/(image|link|navigation)|node:crypto)$/},args=>({path:args.path,namespace:"synthetic"}));
		b.onLoad({filter:/.*/,namespace:"synthetic"},args=>({resolveDir:root,loader:"tsx",contents:{
			"next/link":'export default function Link({href,onClick,...props}){return <a {...props} href={href} onClick={e=>{e.preventDefault();onClick?.(e);window.navigate(href);}}/>}',
			"next/image":'export default function Image({unoptimized,...props}){return <img {...props} src="'+icon+'"/>}',
			"next/navigation":'const router={push:path=>{window.checks.navigation.push(path);window.navigate(path);},replace:path=>window.navigate(path),refresh(){}};export const usePathname=()=>window.path.split("?")[0],useRouter=()=>router;',
			"node:crypto":'export const createHash=()=>{throw Error("unexpected hashing")};export const randomBytes=createHash;',
		}[args.path]}));
	}}],
	write:false,bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},
});
const home=mkdtempSync(join(tmpdir(),"chimplearn-shell-"));
const output=process.env.LH_LAYOUT_OUTPUT;
if(output) mkdirSync(output,{recursive:true});
let browser;
try {
	browser=await puppeteer.launch({
		executablePath:process.env.LH_TEST_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		userDataDir:join(home,"profile"),headless:true,env:{PATH:process.env.PATH,HOME:home,TMPDIR:home},
		args:["--disable-background-networking","--disable-sync","--no-first-run","--disable-default-apps"],
	});
	const page=await browser.newPage();
	await page.setOfflineMode(true);
	page.setDefaultTimeout(4500);
	const errors=[],external=[];
	page.on("pageerror",e=>{errors.push(e.message);console.error(e.stack);});
	page.on("request",r=>{if(/^https?:/.test(r.url()))external.push(r.url().split("?")[0]);});
	await page.setViewport({width:1440,height:900});
	await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);
	await page.setContent("<!doctype html><html><head><style>"+styles+"</style></head><body><div id='fixture'></div></body></html>");
	await page.evaluate(()=>{
		window.process={env:{NODE_ENV:"production",LH_VERSION:"fixture"}};
		for(const name of ["localStorage","sessionStorage"]){
			const rows=new Map();
			Object.defineProperty(window,name,{value:{getItem:key=>rows.get(key)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k),clear:()=>rows.clear()}});
		}
	});
	await page.addScriptTag({content:outputFiles[0].text});
	const wait=async()=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));});
	const size=async(width,height)=>{await page.setViewport({width,height});await wait();};
	const snap=async name=>{await page.mouse.move(1,1);await wait();if(output) await page.screenshot({path:join(output,name+".png")});};
	const test=id=>'[data-testid="'+id+'"]';
	const click=async id=>{await page.click(test(id));await wait();};
	const filter=async kind=>{
		await page.select(test("session-kind-filter"),kind);
		await wait();
		assert.equal(await page.$eval(test("session-kind-filter"),el=>el.value),kind);
	};
	const prompt = ".voice-home-scroll form [role=textbox]";
	const draftText = async () => page.$eval(prompt,el=>el.textContent.trim());
	const clearWriter = async () => {
		await page.focus(prompt);
		await page.$eval(prompt,el=>window.getSelection().selectAllChildren(el));
		await page.keyboard.press("Backspace");
		await wait();
		assert.equal(await draftText(),"");
	};
	const pressTab = async (selector,back=false)=>{
		if(back) await page.keyboard.down("Shift");
		await page.keyboard.press("Tab");
		if(back) await page.keyboard.up("Shift");
		await wait();
		assert.equal(await page.evaluate(s=>document.activeElement.matches(s) ? true :
			document.activeElement.outerHTML.slice(0,120),selector),true,"Expected focus on "+selector);
	};
	const checkWriter = async name=>{
		await snap(name);
		const issues=await page.evaluate(()=>{
			const root=document.querySelector(".voice-home-scroll");
			const issues=[];
			if(root.scrollWidth>root.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1) issues.push("horizontal overflow");
			if(document.documentElement.scrollHeight>innerHeight+1 || scrollY!==0) issues.push("document outside viewport");
			for(const el of root.querySelectorAll("button,select,[role=textbox],.cl-draft-heading,.cl-worked")) {
				if(!el.offsetWidth || el.closest("[hidden],[inert]")) continue;
				const r=el.getBoundingClientRect();
				if(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+2) issues.push(el.dataset.testid||el.outerHTML.slice(0,84));
			}
			return issues;
		});
		assert.deepEqual(issues,[],name+" "+JSON.stringify(issues));
	};
	const checkMenu=async(button,id)=>{
		await page.focus(test(button));
		await page.keyboard.press("Enter");
		await page.waitForSelector(test(id),{visible:true});
		await snap("shell-"+id);
		const bounds=await page.$eval(test(id),el=>{
			const r=el.getBoundingClientRect();
			return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,overflow:el.scrollWidth-el.clientWidth};
		});
		const {width,height}=page.viewport();
		assert.ok(bounds.left>=0&&bounds.top>=0&&bounds.bottom<=height&&bounds.right<=width&&bounds.overflow<=1,id+" "+JSON.stringify(bounds));
		await page.keyboard.press("Escape");
		await page.waitForSelector(test(id),{hidden:true});
		await wait();
		assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("data-testid")),button,"Focus after "+id);
	};
	await page.waitForSelector(".voice-home");
	await wait();
	await snap("shell-home");
	const idle=await page.evaluate(()=>window.checks);
	assert.ok(idle.calls.every(url=>/^\/api\/(?:chats|models|settings|subscriptions|activity|themes|graph\/sources)$/.test(url)),JSON.stringify(idle.calls));
	assert.deepEqual(idle.writes,[]);
	assert.deepEqual(idle.devices,[]);
	assert.equal(idle.discoveries,0);
	assert.equal(await page.$eval(".voice-recent button:first-of-type",el=>el.title),"Speed and velocity");
	assert.ok(await page.$eval(".voice-recent",el=>!el.textContent.includes("The runaway banana")));
	assert.ok(await page.$eval('[data-session-id="demo-1"] .cl-session-title',el=>el.getBoundingClientRect().height>=2*parseFloat(getComputedStyle(el).lineHeight)-1));
	await click("stats-model");
	assert.equal(await page.evaluate(()=>window.checks.discoveries),1);
	await page.keyboard.press("Escape");
	await wait();
	assert.equal(await page.$eval(".waving-chimp",el=>el.getAnimations({subtree:true}).length),0);
	assert.equal(await page.$$eval(".voice-recent button",nodes=>nodes.length),3);
	// The sample shares the session list and keyboard walk. It never becomes
	// an extra recent lesson, a pending answer, a dialog or a synthetic chat.
	const sample = test("sample-session");
	await page.waitForSelector(test("session-row"));
	assert.equal(await page.$(".sample-lesson, .sample-pointer, [role=dialog]"),null);
	assert.equal(await page.$$eval(sample,rows=>rows.length),1);
	// Real keyboard traversal with host Tab capture, then the actual router
	// target for the bookmark. A click must never start the microphone.
	await page.focus(".voice-launch");
	await pressTab(".study-launch button");
	await pressTab(test("home-mode-teach"));
	await pressTab(test("home-mode-practice"));
	await pressTab(test("home-mode-teach"),true);
	await page.focus(".voice-recent button:first-child");
	await page.keyboard.press("Enter");
	await page.waitForSelector(test("opened-session"));
	assert.equal(await page.evaluate(()=>window.path),"/chat/demo-0");
	await page.click('aside [aria-label="Home"]');
	await page.waitForSelector(".voice-recent");
	await wait();
	await page.focus(prompt);
	const beforeTyping = await page.$eval(prompt,el=>el.getBoundingClientRect().top);
	const draft="Explain how angular momentum changes";
	await page.keyboard.type(draft);
	await wait();
	assert.equal(await draftText(),draft);
	assert.ok(Math.abs(await page.$eval(prompt,el=>el.getBoundingClientRect().top)-beforeTyping)<1,"typing moved the starting line");
	assert.equal(await page.$(".voice-recent,[data-testid=open-sample]"),null);
	// An unavailable cost or background-status read must not crash the
	// graph, obscure the writer or discard the draft on the way back.
	await page.evaluate(()=>{window.fail.add("/api/graph/status");window.fail.add("/api/graph/costs");});
	await page.click(".voice-view-toggle");
	await page.waitForSelector(".voice-over-graph");
	await page.waitForFunction(()=>["/api/graph/status","/api/graph/costs"].every(path=>window.checks.calls.includes(path)));
	await snap("shell-graph-opening");
	await page.evaluate(()=>window.fail.clear());
	assert.equal(await page.$eval(".voice-over-graph [role=textbox]",el=>el.textContent),draft);
	await page.click(".voice-view-toggle");
	await page.waitForSelector(prompt);
	assert.equal(await draftText(),draft,"moving between graph and notebook lost the opening");
	await click("home-mode-practice");
	assert.equal(await page.$eval(prompt,el=>el.getAttribute("aria-label")),"What do you want to practice?");
	assert.equal(await draftText(),draft);
	await click("new-session");
	await page.waitForSelector(".cl-draft");
	assert.equal(await draftText(),draft);
	assert.equal(await page.$eval(test("home-mode-teach"),el=>el.getAttribute("aria-pressed")),"true");
	assert.equal(await page.$(".voice-recent,[data-testid=open-sample],[role=log]"),null);
	await checkWriter("shell-new-lesson");
	await click("home-mode-practice");
	await page.waitForSelector(test("practice-props-chip"));
	assert.equal(await page.evaluate(()=>window.path),"/chat/new?mode=practice");
	await checkWriter("shell-new-practice");
	await page.evaluate(()=>window.fail.add("/api/graph"));
	await click("practice-props-chip");
	await page.waitForSelector(".cl-picker-status button");
	await snap("shell-graph-retry");
	await page.evaluate(()=>window.fail.clear());
	await page.click(".cl-picker-status button");
	await page.waitForSelector(test("chain-table-overlay"),{visible:true});
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("chain-table-overlay"),{hidden:true});
	await wait();
	assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("data-testid")),"practice-props-chip","focus should return from the graph");
	await click("practice-props-chip");
	await page.waitForSelector(test("cluster-checkbox-demo-0"));
	await click("cluster-checkbox-demo-0");
	await click("chain-practice-done");
	await page.waitForSelector(test("chain-table-overlay"),{hidden:true});
	assert.match(await page.$eval(test("practice-props-chip"),el=>el.textContent),/1 node selected/);
	assert.equal(await draftText(),draft);
	await click("home-mode-teach");
	assert.equal(await page.evaluate(()=>window.path),"/chat/new");
	await click("new-session-practice");
	await page.waitForSelector(test("practice-props-chip"));
	assert.equal(await draftText(),draft);
	assert.equal(await page.$eval(test("home-mode-practice"),el=>el.getAttribute("aria-pressed")),"true");
	for(const [w,h,font] of [[375,640,16],[320,568,24],[320,568,32]]){
		await size(w,h);
		await page.evaluate(f=>document.documentElement.style.fontSize=f+"px",font);
		await wait();
		await checkWriter("shell-practice-"+w+"-"+font);
	}
	await page.evaluate(()=>document.documentElement.style.fontSize="");
	await size(1440,900);
	await clearWriter();
	const equation="v = 12 m/s";
	await page.keyboard.type(equation);
	await wait();
	assert.equal(await draftText(),equation);
	assert.ok(await page.$(".voice-native [data-tex]"),"typed formula needs a rendered preview");
	await click("sample-session");
	await page.waitForSelector(".sample-lesson");
	await page.focus(".sample-notes");
	await pressTab(".lesson-reading-switch");
	await page.click('aside [aria-label="Home"]');
	await page.waitForSelector(prompt);
	assert.equal(await draftText(),equation,"a sample detour changed the typed equation");
	assert.ok(await page.$(".voice-native [data-tex]"),"sample detour lost the preview");
	await snap("shell-equation-return");
	assert.match(await page.$eval(test("practice-props-chip"),el=>el.textContent),/1 node selected/);
	await click("practice-props-clear");
	assert.equal(await page.$(test("practice-props-clear")),null);
	assert.equal(await page.$eval(test("home-mode-practice"),el=>el.getAttribute("aria-pressed")),"true");
	await click("home-mode-teach");
	await clearWriter();
	await page.waitForSelector(".voice-recent");
	assert.equal(await page.$$eval(sample,nodes=>nodes.length),1);
	assert.deepEqual(await page.evaluate(()=>window.checks.devices),[]);
	assert.deepEqual(await page.evaluate(()=>window.checks.writes),[]);
	await filter("practice");
	assert.equal(await page.$(sample),null);
	await filter("teach");
	await page.waitForSelector(sample);
	await filter("all");
	await page.focus(test("session-search"));
	await page.keyboard.press("ArrowUp");
	await wait();
	assert.ok(await page.$eval(sample,el=>el.className.includes("ring-inset")));
	await page.keyboard.press("ArrowDown");
	await wait();
	assert.equal(await page.$eval(test("session-row-kbd"),el=>el.dataset.sessionId),"demo-0");
	await page.keyboard.type("banana");
	assert.equal(await page.$(test("session-row")),null);
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Enter");
	await page.waitForSelector(".sample-lesson");
	assert.equal(await page.$eval(sample,e=>e.getAttribute("aria-current")),"page");
	assert.equal(await page.$("[role=dialog], .voice-home, .voice-launch"),null);
	assert.equal(await page.$$eval('[data-testid="answered-card"]',nodes=>nodes.length),2);
	assert.deepEqual(await page.evaluate(()=>window.checks.writes),[]);
	await snap("sample-in-sessions");
	await page.click(".sample-notes");
	assert.equal(await page.$eval(".sample-pointer",el=>el.offsetWidth),0);
	await page.click(".sample-notes");
	await page.waitForSelector(".sample-pointer",{visible:true});
	await page.click(".sample-key button");
	await wait();
	const values=()=>page.$$eval(".sample-readings dd",rows=>rows.map(el=>el.textContent));
	assert.deepEqual(await values(),["6 m/s","9 m"]);
	assert.equal(await page.evaluate(()=>window.scrollY),0);
	assert.equal(await page.$eval(".sample-top [aria-current]",el=>el.textContent),"02Notebook");
	await snap("sample-launch");
	const time='[aria-label="Time since launch"]';
	await page.focus(time);
	await page.keyboard.press("Home");
	await wait();
	assert.deepEqual(await values(),["0 m/s","0 m"]);
	for(let i=0;i<20;i++) await page.keyboard.press("ArrowRight");
	await wait();
	assert.deepEqual(await values(),["4 m/s","4 m"]);
	await page.click('.sample-run [role="group"] button:last-child');
	assert.deepEqual(await values(),["8 m/s","8 m"]);
	const compare=".sample-run-actions [aria-pressed]";
	const readings=()=>page.$$eval(".sample-comparison tbody tr",rows=>rows.map(row=>[...row.cells].map(cell=>cell.textContent)));
	await page.focus(compare);
	await page.keyboard.press("Space");
	assert.deepEqual(await readings(),[["1 N","4 m/s","4 m"],["2 N","8 m/s","8 m"]]);
	assert.ok(await page.$(".sample-readings svg .sample-comparison circle"));
	await snap("sample-comparison");
	await page.focus(time);
	await page.keyboard.press("End");
	assert.deepEqual(await readings(),[["1 N","6 m/s","9 m"],["2 N","12 m/s","18 m"]]);
	await page.focus(compare);
	await page.keyboard.press("Enter");
	await page.focus(time);
	await page.keyboard.press("End");
	await wait();
	assert.deepEqual(await values(),["12 m/s","18 m"]);
	await page.click('[aria-label="Replay launch"]');
	await page.waitForFunction(()=>Number(document.querySelector(".sample-run input").value)<2.9);
	await page.click('[aria-label="Pause launch"]');
	await wait();
	const paused=await values();
	await wait();
	assert.deepEqual(await values(),paused);
	await page.click('[aria-label="Play launch"]');
	await page.waitForSelector('[aria-label="Replay launch"]');
	assert.deepEqual(await values(),["12 m/s","18 m"]);
	assert.equal(await page.evaluate(()=>window.scrollY),0);
	await page.click("[data-missed-check] > button");
	assert.equal(await page.$eval("[data-missed-check] > button",e=>e.getAttribute("aria-expanded")),"false");
	await page.click("[data-missed-check] > button");
	await page.click(".sample-top button:nth-child(2)");
	await page.waitForSelector(".sample-paper");
	await page.click(".sample-paper .voice-value-list button");
	assert.ok(await page.$(".sample-paper .voice-step[data-located]"));
	await page.click(".sample-paper .voice-values-toggle");
	assert.ok(await page.$(".sample-paper .voice-value-list[hidden]"));
	await page.click(".sample-paper .voice-values-toggle");
	await page.focus(".sample-paper .voice-graph-link");
	await page.keyboard.press("Enter");
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".sample-run")));
	await page.focus(".sample-run-actions button:last-child");
	await page.keyboard.press("Enter");
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".sample-paper .voice-graph-link")));
	assert.ok(await page.$(".sample-paper .voice-step[data-located]"));
	assert.deepEqual(await page.evaluate(()=>window.checks.writes),[]);
	await snap("sample-linked-work");
	await page.click(".lesson-reading-switch");
	assert.equal(await page.$eval(".lesson-reading-switch",e=>e.getAttribute("aria-pressed")),"false");
	await page.click(".lesson-reading-switch");
	await page.keyboard.press("Escape");
	assert.ok(await page.$(".sample-lesson"));
	await page.click('aside [aria-label="Home"]');
	await page.waitForSelector(".voice-home");
	await page.click('[aria-label="Clear session search"]');
	await wait();
	assert.ok(await page.evaluate(()=>document.activeElement.matches('[data-testid="session-search"]')));
	assert.equal(await page.$$eval('[data-testid="session-row"]',rows=>rows.length),3);
	await page.keyboard.type("no matching lesson");
	await page.waitForFunction(()=>document.body.textContent.includes("No sessions match."));
	await page.keyboard.press("Escape");
	await wait();
	await page.click(".cl-session-empty button");
	assert.ok(await page.evaluate(()=>document.activeElement.matches('[data-testid="session-search"]')));
	assert.equal(await page.$eval(test("session-search"),el=>el.value),"");

	// Actual source placements, including a nested closed branch and an
	// empty folder. Searching temporarily expands only matching branches.
	await page.evaluate(()=>{
		const folder=(id,name,parentId=null)=>({id,name,parentId,createdAt:"2026-01-05T00:00:00.000Z"});
		window.organization={version:1,folders:[folder("forces","Forces and motion"),
			folder("elastic","Elastic collisions and momentum in two dimensions","forces"),folder("empty","Next week")],
			placements:{"demo-1":{folderId:"elastic"}}};
		window.resetShell();
	});
	await page.waitForSelector(test("sidebar-folder-forces"));
	assert.equal(await page.$('[data-session-id="demo-1"]'),null);
	await page.focus(test("sidebar-folder-forces"));
	await page.keyboard.press("Enter");
	await page.waitForSelector(test("sidebar-folder-elastic"));
	await pressTab(test("sidebar-folder-elastic"));
	await page.keyboard.press("Space");
	await page.waitForSelector('[data-session-id="demo-1"]');
	await page.keyboard.down("Shift");
	await page.keyboard.press("F10");
	await page.keyboard.up("Shift");
	await page.waitForSelector(test("folder-context-menu"),{visible:true});
	await page.keyboard.press("ArrowDown");
	assert.ok(await page.evaluate(()=>document.activeElement.matches('[data-testid="folder-ctx-rename"]')));
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("folder-context-menu"),{hidden:true});
	await wait();
	assert.ok(await page.evaluate(()=>document.activeElement.matches('[data-testid="sidebar-folder-elastic"]')));
	await click("sidebar-folder-empty");
	assert.ok(await page.$(".cl-empty-folder"));
	await snap("shell-folders");
	await click("sidebar-folder-forces");
	await page.focus(test("session-search"));
	await page.keyboard.type("elastic");
	await page.waitForSelector('[data-session-id="demo-1"]');
	assert.equal(await page.$(sample),null);
	await page.click('[aria-label="Clear session search"]');
	assert.equal(await page.$('[data-session-id="demo-1"]'),null);
	await click("sidebar-add-folder");
	await page.waitForSelector(test("sidebar-new-folder-row")+" input");
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("sidebar-new-folder-row"),{hidden:true});
	await filter("practice");
	assert.equal(await page.$(test("sidebar-folder-forces")),null);
	assert.equal(await page.$(sample),null);
	await page.evaluate(()=>{window.compact=true;window.resetShell();});
	await page.waitForSelector('[data-session-id="demo-2"]');
	assert.equal(await page.$eval(test("session-kind-filter"),el=>el.value),"practice");
	assert.equal(await page.$(sample),null);
	await filter("all");
	await page.waitForSelector(sample+".h-8");
	assert.equal(await page.$$eval(sample,nodes=>nodes.length),1);
	await snap("shell-compact");
	await page.evaluate(()=>{
		window.compact=false;window.organization={version:1,folders:[],placements:{}};
		window.resetShell();
	});
	await page.waitForSelector(test("session-row"));
	await page.focus(test("settings-entry"));
	await page.keyboard.press("Enter");
	await page.waitForSelector(test("settings-dialog"));
	assert.ok(await page.evaluate(()=>!!document.activeElement.closest('[role="dialog"]')));
	for (const [width,height] of [[1440,900],[375,630],[650,450],[320,568]]){
		await size(width,height);
		await page.evaluate(px=>document.documentElement.style.fontSize=px+"px",width===320?24:16);
		for(const id of ["keys","appearance","agent","graph","keyboard","general"]){
			if(await page.$eval(".settings-jump",e=>e.offsetWidth>0)) {await page.select(".settings-jump",id);await wait();}
			else await click("settings-nav-"+id);
			await snap("shell-"+id+"-"+width);
			assert.equal(await page.$eval(test("settings-content"),el=>el.scrollWidth<=el.clientWidth+1),true,"settings overflow "+width+" "+id);
			assert.equal(await page.$eval(test("settings-nav-"+id),el=>el.getAttribute("aria-current")),"true");
			if(width===320) {
				const hidden=await page.$eval(test("settings-content"),el=>[...el.querySelectorAll("button,input,select")].filter(n=>{
					if(!n.offsetWidth || n.disabled || n.closest("[hidden],[inert]")) return false;
					const r=n.getBoundingClientRect(), c=el.getBoundingClientRect();
					return r.left<c.left-1||r.right>c.right+1;
				}).map(n=>n.getAttribute("data-testid")||n.outerHTML.slice(0,60)));
				assert.deepEqual(hidden,[],id+" has unusable controls");
				if(id==="keys") await checkMenu("add-provider","add-provider-menu");
			}
		}
	}
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("settings-dialog"),{hidden:true});
	await snap("shell-narrow");
	assert.ok(await page.$eval(".voice-home-scroll",el=>el.scrollWidth<=el.clientWidth+1),"Home actions must fit at 320 px");
	for(const button of ["stats-model","stats-thinking","home-mode-practice","home-mode-teach"]) {
		assert.ok(await page.$eval(test(button),el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}),button+" must be visible");
	}
	await checkMenu("stats-model","model-menu");
	assert.ok(await page.$eval(".voice-home-scroll",el=>el.getBoundingClientRect().top>=document.querySelector(".voice-view-toggle").getBoundingClientRect().bottom));
	await snap("shell-narrow-return");
	await page.evaluate(()=>{document.documentElement.style.fontSize="32px";});
	await page.focus(prompt);
	await page.$eval(prompt,el=>el.scrollIntoView({block:"center"}));
	await snap("shell-home-zoom");
	assert.ok(await page.$eval(prompt,el=>el.offsetWidth>=el.closest("form").offsetWidth*.8),"The prompt needs a full line at 200% text");
	await page.keyboard.type("How does the direction of momentum change?");
	await wait();
	assert.ok(await page.$eval(prompt,el=>el.textContent.includes("momentum change?")&&el.scrollWidth<=el.clientWidth+1));
	await clearWriter();
	assert.ok(await page.$eval(".voice-home-scroll",el=>el.scrollWidth<=el.clientWidth+1),"Home must fit with double-size text");
	await page.evaluate(()=>{document.documentElement.style.fontSize="24px";});
	await wait();
	await page.focus('[aria-label="Open sidebar"]');
	await page.keyboard.press("Enter");
	await page.waitForSelector("[data-sidebar-drawer]");
	await snap("shell-drawer");
	await pressTab(test("new-session"));
	await pressTab(test("new-session-practice"));
	await pressTab(test("session-kind-filter"));
	await pressTab(test("sidebar-add-folder"));
	await pressTab(test("session-search"));
	await page.evaluate(()=>document.documentElement.style.fontSize="32px");
	await snap("shell-drawer-zoom");
	assert.ok(await page.$eval(test("session-list"),el=>el.clientHeight>=100 && el.scrollWidth<=el.clientWidth+1));
	await page.focus(sample);
	await page.$eval(sample,el=>el.scrollIntoView({block:"center"}));
	await snap("shell-drawer-zoom-sample");
	assert.ok(await page.$eval(sample,el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1;}));
	await page.evaluate(()=>document.documentElement.style.fontSize="24px");
	await wait();
	await page.focus('[aria-label="Close sidebar"]');
	assert.ok(await page.$eval("aside.sidebar-motion",el=>el.offsetWidth===innerWidth && el.getAnimations().length===0));
	assert.ok(await page.evaluate(()=>document.activeElement.matches('[aria-label="Close sidebar"]')));
	assert.equal(await page.$eval(test("file-path-drop-zone"),el=>getComputedStyle(el).visibility),"hidden");
	await page.focus(test("settings-entry"));
	await page.keyboard.press("Enter");
	await page.waitForSelector(".settings-jump",{visible:true});
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("settings-dialog"),{hidden:true});
	await wait();
	assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("data-testid")||document.activeElement.outerHTML.slice(0,150)),"settings-entry");
	await page.keyboard.press("Escape");
	await page.waitForSelector("[data-sidebar-drawer]",{hidden:true});
	await wait();
	assert.ok(await page.evaluate(()=>document.activeElement.matches('[aria-label="Open sidebar"]')));
	await size(1440,900);
	await page.evaluate(()=>{
		document.documentElement.style.fontSize="";
		window.fail.add("/api/chats");
		window.theme("chimpland");
	});
	await page.waitForSelector(test("retry-sessions"));
	await page.waitForSelector(test("retry-recent"));
	assert.equal(await page.evaluate(()=>document.body.textContent.includes("No sessions yet.")),false);
	await snap("shell-unavailable");
	await page.evaluate(()=>window.fail.clear());
	await click("retry-sessions");
	await click("retry-recent");
	await page.waitForSelector("[data-session-id]");
	await page.waitForSelector(".voice-lesson-number");
	await snap("shell-home-dark");
	await page.evaluate(()=>window.fail.add("/api/settings"));
	await click("settings-entry");
	await page.waitForSelector(test("retry-settings"));
	await snap("settings-retry");
	await page.evaluate(()=>window.fail.clear());
	await click("retry-settings");
	await click("settings-nav-appearance");
	await page.waitForSelector(test("row-theme"));
	await snap("settings-dark");
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("settings-dialog"),{hidden:true});
	await page.evaluate(()=>{window.chats=[];window.configured=false;window.theme("chimpland-paper");});
	await page.waitForSelector(sample);
	await page.waitForFunction(()=>!document.querySelector('[data-testid="session-row"]') && !document.body.textContent.includes("Loading…"));
	assert.equal(await page.evaluate(()=>document.body.textContent.includes("No sessions yet.")),false);
	assert.equal(await page.$(".sample-pointer, [role=dialog]"),null);
	await page.waitForSelector(".voice-setup");
	assert.equal(await page.$(".voice-recent"),null);
	assert.equal(await page.$$eval(sample,nodes=>nodes.length),1);
	assert.ok(await page.$eval(test("open-sample"),el=>el.textContent.includes("The runaway banana")));
	await checkWriter("shell-first-run");
	assert.equal(await page.$(test("stats-thinking")),null);
	assert.match(await page.$eval(test("stats-model"),el=>el.textContent),/Choose model/);
	await filter("practice");
	await page.waitForSelector(".cl-session-empty");
	assert.equal(await page.$(sample),null);
	assert.ok(await page.$eval(".cl-session-empty",el=>el.textContent.includes("No practice sessions yet.")));
	await page.click(".cl-session-empty button");
	await page.waitForSelector(sample);
	assert.equal(await page.$eval(test("session-kind-filter"),el=>el.value),"all");
	await page.focus(prompt);
	await page.keyboard.type("Keep this question");
	await page.keyboard.press("Enter");
	await page.waitForSelector(test("setup-dialog"));
	assert.equal(await draftText(),"Keep this question");
	await page.keyboard.press("Escape");
	await page.waitForSelector(test("setup-dialog"),{hidden:true});
	assert.equal(await draftText(),"Keep this question");
	await clearWriter();
	await size(375,640);
	await checkWriter("shell-first-run-narrow");
	assert.ok(await page.$eval(prompt,el=>el.getBoundingClientRect().bottom<innerHeight));
	for(const font of [24,32]) {
		await page.evaluate(size=>document.documentElement.style.fontSize=size+"px",font);
		await size(320,568);
		await page.evaluate(()=>document.querySelector(".voice-home-scroll").scrollTop=0);
		await checkWriter("shell-setup-320-"+font);
		assert.equal(await page.$eval(".voice-setup",el=>el.offsetWidth),0);
		assert.ok(await page.$eval(prompt,el=>el.getBoundingClientRect().top+32<=innerHeight),"opening line needs to be visible at "+font+"px");
		await page.focus(".cl-setup-toggle");
		await page.keyboard.press("Enter");
		await page.waitForSelector(".voice-setup",{visible:true});
		await checkWriter("shell-setup-open-320-"+font);
		assert.ok(await page.$eval(".voice-setup button",el=>el.getBoundingClientRect().bottom<=innerHeight));
		await page.keyboard.press("Enter");
		await page.waitForSelector(".voice-setup",{hidden:true});
		await page.focus(prompt);
		await page.$eval(prompt,el=>el.scrollIntoView({block:"center"}));
		await page.keyboard.type("Practice");
		assert.equal(await draftText(),"Practice");
		await clearWriter();
	}
	await page.evaluate(()=>{document.documentElement.style.fontSize="";document.querySelector(".voice-home-scroll").scrollTop=0;});
	await size(375,640);
	await page.click('[aria-label="Open sidebar"]');
	await page.waitForSelector("[data-sidebar-drawer]");
	await snap("shell-drawer-fresh");
	assert.equal(await page.$('[role="tooltip"]'),null);
	await click("sample-session");
	await page.waitForSelector(".sample-lesson");
	assert.equal(await page.$("[data-sidebar-drawer],[role=dialog]"),null);
	await page.click('[aria-label="Open sidebar"]');
	await page.waitForSelector("[data-sidebar-drawer]");
	await page.focus(test("session-search"));
	await page.keyboard.type("sample");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Enter");
	await page.waitForSelector(".sample-pointer");
	await page.waitForSelector("[data-sidebar-drawer]",{hidden:true});
	assert.equal(await page.$("[data-sidebar-drawer],[role=dialog]"),null);
	for(const [w,h,font,theme] of [[1280,850,16,"chimpland-paper"],[1440,900,16,"chimpland"],[640,650,20,"chimpland-paper"],[375,720,16,"chimpland"],[320,568,24,"chimpland-paper"],[320,568,32,"chimpland"],[640,360,32,"chimpland"]]){
		await page.evaluate(({theme,font})=>{
			window.theme(theme);
			document.documentElement.style.fontSize=font+"px";
		},{theme,font});
		await size(w,h);
		await page.waitForSelector(".sample-top");
		await page.evaluate(()=>{
			document.documentElement.classList.add("lh-electron");
			document.documentElement.dataset.lhPlatform="darwin";
			document.querySelector(".sample-scroll").scrollTop=0;
		});
		await wait();
		const issues=await page.evaluate(()=>{
			const scroll=document.querySelector(".sample-scroll");
			const problems=[];
			if(scroll.scrollWidth>scroll.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1)problems.push("page overflow");
			if(scrollY!==0||document.documentElement.scrollHeight>innerHeight+1)problems.push("session header escaped the viewport");
			if(document.activeElement.closest("[inert]"))problems.push("focus left on hidden sidebar control");
			if(!document.fonts.check('26px "Reenie Beanie"'))problems.push("handwriting missing");
			for(const el of document.querySelectorAll(".sample-pointer,.sample-top button,.sample-paper,.sample-activities li,.sample-lesson .lesson-reading-switch,.sample-run,.sample-run figcaption,.sample-transport,.sample-readings")){
				const r=el.getBoundingClientRect();
				if(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+2)problems.push(el.className+" "+el.textContent.slice(0,32));
			}
			return problems;
		});
		await snap("sample-"+theme+"-"+w);
		assert.deepEqual(issues,[],w+"px "+issues.join(", "));
		await page.click(".sample-key button");
		await wait();
		await snap("sample-launch-"+theme+"-"+w);
		assert.ok(await page.$eval(".sample-transport input",el=>el.clientWidth>=72),"Time control too short to scrub at "+w);
		assert.ok(await page.$eval(".sample-scroll",el=>el.clientHeight>innerHeight*.6),"Index crowded out the lesson at "+w);
		await page.click(compare);
		await wait();
		assert.deepEqual(await readings(),[["1 N","6 m/s","9 m"],["2 N","12 m/s","18 m"]]);
		assert.ok(await page.$$eval(".sample-run,.sample-readings,.sample-run-actions",els=>els.every(el=>el.scrollWidth<=el.clientWidth+2)));
		if(w<=375){
			await snap("sample-compare-"+w+"-"+font);
			assert.ok(await page.$$eval(".sample-comparison thead th",headings=>headings.every(el=>
				el.scrollWidth<=el.clientWidth+1&&el.clientHeight<parseFloat(getComputedStyle(el).lineHeight)*1.7
			)),"Broken comparison heading at "+w);
			assert.ok(await page.$eval(".sample-comparison tbody",rows=>{
				const visible=rows.closest(".sample-scroll").getBoundingClientRect();
				const {top,bottom}=rows.getBoundingClientRect();
				return top>=visible.top-1&&bottom<=visible.bottom+1;
			}),"Push comparison not visible at "+w);
		}
		await page.click(compare);
		if(w<=375){
			await page.focus(".sample-run-actions button:last-child");
			await page.keyboard.press("Enter");
			await wait();
			assert.ok(await page.evaluate(()=>{
				const link=document.activeElement, frame=link.closest(".sample-scroll").getBoundingClientRect(), rect=link.getBoundingClientRect();
				return link.matches(".sample-paper .voice-graph-link") && rect.top>=frame.top-1 && rect.bottom<=frame.bottom+1 && window.scrollY===0;
			}),"Back to calculation hid keyboard focus at "+w);
		}
		if(w>1000){
			for(const [i,name] of ["Notebook","Practice","Study"].entries()){
				await page.click(".sample-top button:nth-child("+(i+2)+")");
				await wait();
				assert.equal(await page.evaluate(()=>document.activeElement.hasAttribute("data-sample-stop")),true);
				assert.equal(await page.evaluate(()=>window.scrollY),0);
				assert.ok(await page.$eval(".sample-top [aria-current]",el=>el.textContent.includes(el.ownerDocument.activeElement.querySelector("span").textContent)));
				await snap("sample-"+name+"-"+theme);
			}
		}
	}
	await page.click(".sample-finish");
	await page.waitForSelector(".voice-home");
	assert.equal(await page.$(".sample-pointer"),null);
	// Direct-route cold mount, independent of the sidebar and Home shortcut.
	await page.evaluate(()=>{window.navigate("/chat/sample/banana");window.resetShell();});
	await page.waitForSelector(".sample-lesson");
	assert.equal(await page.$$eval(sample,els=>els.length),1);
	assert.equal(await page.$("[role=dialog],.voice-home"),null);
	assert.equal(await page.$$eval('[data-testid="answered-card"]',els=>els.length),2);
	await page.click(".sample-finish");
	await page.waitForSelector(test("open-sample"));
	assert.deepEqual(await page.evaluate(()=>window.chats),[]);
	assert.equal(await page.$(".voice-recent"),null);
	await checkDiagrams({page,wait,size,snap});

	// The guide images show the fresh Sessions index with no active search
	// and no learner history. Use the ordinary Mac layout and bundled fonts.
	await page.evaluate(()=>{
		document.documentElement.style.fontSize="16px";
		document.documentElement.classList.add("lh-electron");
		document.documentElement.dataset.lhPlatform="darwin";
		window.configured=false; window.chats=[]; window.compact=false;
		localStorage.clear(); window.navigate("/chat/sample/banana");
		window.theme("chimpland-paper"); window.resetShell();
	});
	await size(1280,850);
	await page.waitForSelector(".sample-pointer");
	await page.waitForSelector(test("sample-session"),{visible:true});
	assert.equal(await page.$eval(test("session-search"),el=>el.value),"");
	assert.equal(await page.$("[role=dialog]"),null);
	await snap("guide-sample");
	await page.evaluate(()=>window.theme("chimpland"));
	await size(1440,900);
	await page.waitForSelector(".sample-key button");
	await page.click(".sample-key button");
	await page.waitForSelector(".sample-transport input");
	await snap("guide-launch");
	const {checkPreferences}=await import("./check-preferences.mjs");
	await checkPreferences({page,wait,size,snap,test,click,prompt,draftText,pressTab});
	const checks=await page.evaluate(()=>window.checks);
	assert.deepEqual(checks.devices,[]);
	assert.deepEqual(checks.writes,[]);
	assert.ok(!checks.calls.some(path=>path==="sample-values"||path.startsWith("/api/chats/sample")),"sample attempted to read student data");
	assert.deepEqual(checks.navigation,["/chat/demo-0","/chat/new","/chat/new?mode=practice",
		"/chat/sample/banana","/chat/sample/banana","/chat/sample/banana","/chat/sample/banana"]);
	assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
	console.log("Offline shell passed. Direct sample, resume, draft and equation recovery, graph picks, folders, drawer, cart, notes, keyboard, setup, retry, reduced motion, both themes and 24 settings layouts checked. No external requests, history or progress writes, or device calls.");
} finally {
	await browser?.close();
	rmSync(home,{recursive:true,force:true});
}

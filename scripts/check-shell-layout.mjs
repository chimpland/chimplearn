// Full synthetic Chimplearn shell. Local bundled assets, intercepted APIs, no server or device.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import puppeteer from "puppeteer-core";

const root = resolve(import.meta.dirname, "..");
const read = file => readFileSync(join(root, file), "utf8");
const embed = name => "url(data:font/" + name.split(".").at(-1) + ";base64," + readFileSync(join(root, name)).toString("base64") + ")";
const globals = read("app/globals.css").replace('@import "tailwindcss";', '@import "tailwindcss" source(none); @source "../components";');
const compiled = await postcss([tailwind({base: root})]).process(globals, {from: join(root, "app/globals.css")});
const styles = [
	read("node_modules/katex/dist/katex.min.css").replace(/url\((fonts\/KaTeX_[\w-]+\.woff2)\)/g, (_, file) => embed("node_modules/katex/dist/" + file)),
	compiled.css, read("app/voice.css"), ...["study","review","learning-map","physics-lab","teach-back"].map(file => read("components/study/"+file+".css")), read("app/chimpland.css"), read("app/lesson.css"), read("app/answer.css"),
].join("\n").replace(/url\(["']?(\/fonts\/[\w.-]+)["']?\)/g, (_, file) => embed("public" + file));

const icon = "data:image/png;base64," + readFileSync(join(root,"public/chimplearn.png")).toString("base64");
const {outputFiles} = await build({
	stdin: {resolveDir:root,loader:"tsx",contents:String.raw`
		import {createRoot} from "react-dom/client";
		import {AppShell, SidebarProvider} from "./components/sidebar";
		import {ActivityProvider} from "./components/activity-dock";
		import {AppearanceProvider} from "./components/settings/appearance";
		import {Home} from "./components/home";
		import {resolveTheme} from "./src/core/themes";
		import {ServerEventsProvider} from "./components/server-events";
		import {useSettingsDialog} from "./components/settings/settings-dialog";
		import {useState} from "react";
		const checks = window.checks = {calls:[], navigation:[], devices:[], writes:[], discoveries:0};
		const fail = window.fail = new Set();
		const titles = ["Speed and velocity","What happens to the direction of momentum after an elastic collision on a level surface?".repeat(3),"A".repeat(140)];
		window.chats = titles.map((title,i)=>({id:"demo-"+i,title,kind:i===2?"practice":"teach",updatedAt:new Date(Date.now()-(i+1)*86400000).toISOString()}));
		const model = {id:"example",provider:"fixture"};
		const pin = {model,thinkingLevel:"off"};
		window.lh = {platform:"darwin",getUpdateState:async()=>({status:"disabled",revision:1}),expandWindow:()=>{}};
		window.lhVoice = {start:()=>checks.devices.push("microphone"),readPage:()=>checks.devices.push("scan"),
			studyProgress:async()=>null,values:async()=>null,listen:()=>()=>{}};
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
				"/api/graph/sources":{sources:[]}, "/api/activity":{}, "/api/themes":{}, "/api/study":{cards:[]},
			};
			return path in routes ? Response.json(routes[path]) : Response.json({error:"Unavailable"},{status:503});
		};
		function Controls(){
			window.settings = useSettingsDialog().open;
			return <Home initialConfigured={window.configured}/>;
		}
		function Fixture(){
			const [theme,change] = useState("chimpland-paper");
			window.theme = change;
			return <AppearanceProvider key={theme} initialAppearance={{theme}} initialTheme={resolveTheme(theme)} defaultTheme={theme}>
				<SidebarProvider><ActivityProvider><AppShell><Controls/></AppShell></ActivityProvider></SidebarProvider>
			</AppearanceProvider>;
		}
		window.configured=true;
		createRoot(document.getElementById("fixture")).render(<ServerEventsProvider connect={()=>({onOpen(){},onEvent(){},close(){}})}><Fixture/></ServerEventsProvider>);
	`},
	plugins:[{name:"offline-router",setup(b){
		b.onResolve({filter:/^(next\/(image|link|navigation)|node:crypto)$/},args=>({path:args.path,namespace:"synthetic"}));
		b.onLoad({filter:/.*/,namespace:"synthetic"},args=>({resolveDir:root,loader:"tsx",contents:{
			"next/link":'export default function Link(props){return <a {...props}/>}',
			"next/image":'export default function Image({unoptimized,...props}){return <img {...props} src="'+icon+'"/>}',
			"next/navigation":'const router={push:path=>window.checks.navigation.push(path),refresh(){}};export const usePathname=()=>"/",useRouter=()=>router;',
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
	const snap=async name=>{await wait();if(output) await page.screenshot({path:join(output,name+".png")});};
	const test=id=>'[data-testid="'+id+'"]';
	const click=async id=>{await page.click(test(id));await wait();};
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
	await click("stats-model");
	assert.equal(await page.evaluate(()=>window.checks.discoveries),1);
	await page.keyboard.press("Escape");
	await wait();
	assert.equal(await page.$eval(".waving-chimp",el=>el.getAnimations({subtree:true}).length),0);
	assert.equal(await page.$$eval(".voice-recent button",nodes=>nodes.length),3);
	await page.focus(test("session-search"));
	await page.keyboard.type("no matching lesson");
	await page.waitForFunction(()=>document.body.textContent.includes("No sessions match."));
	await page.keyboard.press("Escape");
	await wait();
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
	const prompt = ".voice-home-scroll form [role=textbox]";
	await page.focus(prompt);
	await page.$eval(prompt,el=>el.scrollIntoView({block:"center"}));
	await snap("shell-home-zoom");
	assert.ok(await page.$eval(prompt,el=>el.offsetWidth>=el.closest("form").offsetWidth*.8),"The prompt needs a full line at 200% text");
	await page.keyboard.type("How does the direction of momentum change?");
	await wait();
	assert.ok(await page.$eval(prompt,el=>el.textContent.includes("momentum change?")&&el.scrollWidth<=el.clientWidth+1));
	await page.$eval(prompt,el=>window.getSelection().selectAllChildren(el));
	await page.keyboard.press("Backspace");
	await wait();
	assert.equal(await page.$eval(prompt,el=>el.textContent.trim()),"");
	assert.ok(await page.$eval(".voice-home-scroll",el=>el.scrollWidth<=el.clientWidth+1),"Home must fit with double-size text");
	await page.evaluate(()=>{document.documentElement.style.fontSize="24px";});
	await wait();
	await page.focus('[aria-label="Open sidebar"]');
	await page.keyboard.press("Enter");
	await page.waitForSelector("[data-sidebar-drawer]");
	await snap("shell-drawer");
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
	await page.waitForFunction(()=>document.body.textContent.includes("No sessions yet."));
	await page.waitForSelector(".voice-setup");
	assert.equal(await page.$(".voice-recent"),null);
	await snap("shell-first-run");
	await size(375,640);
	await snap("shell-first-run-narrow");
	const checks=await page.evaluate(()=>window.checks);
	assert.deepEqual(checks.devices,[]);
	assert.deepEqual(checks.writes,[]);
	assert.deepEqual(checks.navigation,[]);
	assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
	console.log("Offline shell passed. No external requests, writes or device calls. Empty, unavailable, retry, long titles, keyboard, reduced motion, both themes and 24 settings layouts checked.");
} finally {
	await browser?.close();
	rmSync(home,{recursive:true,force:true});
}

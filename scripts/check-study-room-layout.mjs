// Render the notebook, voice routing and all activities together. The speech
// target below is synthetic. No app, server, device or user profile is opened.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";

const root = resolve(import.meta.dirname,"..");
const math = join(root,"node_modules/katex/dist");
const katex = readFileSync(join(math,"katex.min.css"),"utf8")
	.replace(/url\((fonts\/KaTeX_[\w-]+\.woff2)\)/g,(_,name)=>
		"url(data:font/woff2;base64,"+readFileSync(join(math,name)).toString("base64")+")");
const styles = ["app/voice", ...["study","review","learning-map","physics-lab","teach-back"].map(name=>"components/study/"+name)]
	.map(file=>readFileSync(join(root,file+".css"),"utf8")).join("\n");
const chimpland = readFileSync(join(root,"app/chimpland.css"),"utf8")
	.replace(/url\("(\/fonts\/[\w.-]+)"\)/g,(_,name)=>
		"url(data:font/"+name.split(".").at(-1)+";base64,"+readFileSync(join(root,"public",name)).toString("base64")+")");
const {outputFiles} = await build({
	stdin:{
		resolveDir:root, loader:"tsx",
		contents:`
			import {useState} from "react";
			import {createRoot} from "react-dom/client";
			import {StudyRoom} from "./components/study/studio";
			import {InteractionLayersProvider} from "./components/interaction-layers";
			import {VoiceField} from "./components/voice-field";
			import {VoiceSession} from "./components/voice-session";
			import {starter} from "./components/study/data";
			import {resolveTheme,themeVars} from "./src/core/themes";
			window.setTheme = id => {
				const root=document.documentElement,theme=resolveTheme(id);
				root.dataset.lhTheme=theme.id;
				root.className=theme.mode;
				for(const [name,value] of Object.entries(themeVars(theme.colors,theme.mode))) root.style.setProperty(name,value);
			};
			import {initialProgress,updateProgress} from "./electron/study-ledger.cjs";
			let target, ledger = initialProgress();
			window.calls = {posts:0, submits:0, mic:0, camera:0};
			window.lhVoice = {studyProgress: async change=>{
				if (window.storageDown) throw Error("Synthetic ledger unavailable");
				if (change) ledger=updateProgress(ledger,change);
				return structuredClone(ledger);
			}};
			window.readLedger = ()=>structuredClone(ledger);
			Object.defineProperty(navigator,"mediaDevices",{value:{
				getUserMedia:async()=>{window.calls.camera++;throw Error("Unexpected media request");}
			}});
			window.fetch = async (url,options)=>{
				if (url!=="/api/study" || options?.method==="POST") {window.calls.posts++;throw Error("Unexpected request");}
				if (window.noCards) return Response.json({cards:[]});
				if (window.lessonsDown) return new Response("", {status:503});
				return Response.json({cards:starter.map((card,i)=>({
					...card,topicId:"wind",topic:"Wind",id:"review-"+String(i).repeat(32),
					attemptedAt:Date.now()-86400000, selected:[(card.correct[0]+1)%4], confidence:.85,
				}))});
			};
			window.say = (...words)=>words.forEach(text=>target.final(text));
			function Fixture() {
				const [value,setValue] = useState("");
				const [active,setActive] = useState(false);
				const [speechSource,setSpeechSource] = useState("mac");
				function stop(){target.end();setActive(false);}
				const recorder = {
					claimVoice:editor=>{target=editor;return ()=>{target=null;};},
					destinationId:"main", active, phase:active?"recording":"idle", speechSource, setSpeechSource,
					cancel:stop,stop,toggle:()=>{window.calls.mic++;setActive(true);}
				};
				return <StudyRoom path="/fixture"><main><VoiceSession recorder={recorder}>
					<VoiceField kind="topic" value={value} onChange={setValue} onSubmit={()=>window.calls.submits++}><span/></VoiceField>
				</VoiceSession></main></StudyRoom>;
			}
			createRoot(document.querySelector("#fixture")).render(<InteractionLayersProvider><Fixture/></InteractionLayersProvider>);
		`,
	},
	// The core barrel also exports a server hash. Use only the browser exports.
	plugins:[{name:"study-core",setup(builder){
		builder.onLoad({filter:/\/src\/core\/index\.ts$/},()=>({
			contents:[
				'export {fuzzyScore} from "./fuzzy.ts";',
				'export {readContentSpans} from "./content-reader.ts";',
				'export {parseComposerTokens} from "./composer-tokens.ts";',
				'export {filePathLabel, isDirectoryReference} from "./file-paths.ts";',
				'export {citationLabel} from "./citations.ts";',
				'export {formatVoiceWork, joinVoiceMath, originalUnit, reviseMotion, spokenScalar} from "./voice-math.ts";',
				'export {parseVariableTarget as voiceVariable} from "./voice-math/parser.ts";',
				'export {motionAt} from "./voice-math/graph.ts";',
				'export * from "./teach-back.ts";',
			].join("\n"), resolveDir:join(root,"src/core"),loader:"ts",
		}));
	}}],
	bundle:true, write:false, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
});

const output = process.env.LH_LAYOUT_OUTPUT;
if (output) mkdirSync(output,{recursive:true});
const home = mkdtempSync(join(tmpdir(),"chimplearn-room-"));
let browser;
try {
	browser = await puppeteer.launch({
		executablePath:process.env.LH_TEST_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		userDataDir:join(home,"profile"),headless:true,env:{PATH:process.env.PATH, HOME:home, TMPDIR:home},
		args:["--disable-background-networking","--disable-sync","--no-first-run","--disable-default-apps"],
	});
	const page = await browser.newPage();
	await page.setOfflineMode(true);
	page.setDefaultTimeout(5000);
	const errors = [];
	page.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
	await page.setContent(`<!doctype html><html><head><style>
		* {box-sizing:border-box; margin:0; padding:0;}
		button, textarea, input, select {font:inherit; color:inherit; background:none; border:none;}
		.sr-only {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
		:root {color-scheme:light;--background:#fafafa;--foreground:#242424;--card:#fff;--border:#ddd;--muted-foreground:#737373;}
		.dark {color-scheme:dark;--background:#141414;--foreground:#e6e6e6;--card:#1c1c1c;--border:#434343;--muted-foreground:#8d8d8d;}
		#fixture {display:flex; height:100vh; background:var(--background);color:var(--foreground);}
		main {flex:1; min-width:0; padding:1rem; overflow-y:auto;}
		${katex}
		${styles}
		${chimpland}
	</style></head><body><div id="fixture"></div></body></html>`);
	await page.addScriptTag({content:outputFiles[0].text});
	const say = (...lines)=>page.evaluate(lines=>window.say(...lines),lines);
	const visible = selector=>page.waitForSelector(selector,{visible:true});
	const settle = ()=>page.evaluate(async ()=>{
		await document.fonts.ready;
		await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
	});
	async function snap(label) {
		if (!output) return;
		await page.mouse.move(1,1);
		await settle();
		const panel = await page.$(".study-panel");
		await panel.screenshot({path:join(output,label+".png")});
	}
	// Inspect text nodes as well as controls. SVG labels, inherited form
	// styles and nested activity styles can bypass the host typeface.
	async function checkType(selector, label) {
		const mismatches = await page.$eval(selector, async scope=>{
			await document.fonts.ready;
			const issues = [];
			for (const el of scope.querySelectorAll("*")) {
				if (el.closest(".katex,math,code,pre,kbd") || !el.getBoundingClientRect().width) continue;
				const hasText = [...el.childNodes].some(n=>n.nodeType===Node.TEXT_NODE && n.textContent.trim());
				if (!hasText && !el.matches("input,textarea,select")) continue;
				const family = getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g,"");
				if (!["Lexend Deca","CMU Serif","Reenie Beanie"].includes(family)) issues.push([el.localName, family]);
			}
			return issues;
		});
		assert.deepEqual(mismatches,[],label+" used unexpected fonts: "+JSON.stringify(mismatches));
	}
	await visible(".study-launch button");
	await visible(".voice-intro .waving-chimp[aria-hidden=true]");
	assert.deepEqual(await page.$$eval(".voice-intro button",buttons=>buttons.map(b=>b.textContent.trim())),["Start talking", "Study room"]);
	await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);
	assert.equal(await page.$eval(".waving-chimp",el=>el.getAnimations({subtree:true}).length),0);
	await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"no-preference"}]);
	// Test automatic playback before seeking. A paused animation also
	// responds to currentTime, even though it never moves on its own.
	await page.waitForFunction(()=>{
		const wave = document.querySelector(".chimp-arm")?.getAnimations()[0];
		return wave?.playState==="running" && wave.currentTime>300;
	});
	const greeting = await page.$eval(".waving-chimp",el=>{
		const animations = el.getAnimations({subtree:true});
		const paw = el.querySelector(".chimp-paw");
		const duration = animations[0].effect.getTiming().duration;
		const pose = time=>{
			for (const animation of animations) {
				animation.pause();
				animation.currentTime = time;
			}
			return new DOMPoint(-1,-6).matrixTransform(paw.getScreenCTM());
		};
		const span = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
		const first = span(pose(450),pose(850));
		// The quiet greeting waves twice and stops. A fresh focus
		// replays the greeting, leaving no idle loop in the notebook.
		const second = span(pose(1220),pose(1620));
		const stopped = span(pose(duration+450),pose(duration+850));
		const resting = span(pose(duration*.66),pose(duration*.95));
		window.dispatchEvent(new Event("focus"));
		const greeted = animations.every(a=>a.currentTime===0);
		const repeat = span(pose(450),pose(850));
		for (const a of animations) a.play();
		return {moving:first>8, second:second>8, repeat:repeat>8, resting:resting<.1, stopped:stopped<.1, greeted};
	});
	assert.deepEqual(greeting,{moving:true,second:true,repeat:true,resting:true,stopped:true,greeted:true});
	// A hidden command input must not consume panel shortcuts.
	await page.setViewport({width:375,height:620});
	await page.click(".voice-source-picker button");
	await visible(".voice-keyboard input");
	await page.focus(".voice-keyboard input");
	await page.keyboard.type("Open study room.");
	await page.keyboard.press("Enter");
	await visible(".study-activities");
	assert.ok(await page.evaluate(()=>!!document.activeElement.closest(".study-panel")));
	await page.keyboard.press("6");
	await visible(".study-review");
	assert.equal(await page.$eval(".study-panel h2",el=>el.textContent),"Quests");
	await page.keyboard.press("Escape");
	await settle();
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".voice-keyboard input") && !document.activeElement.value));
	await page.click("[aria-label='Return to typing']");
	await visible(".voice-launch");
	assert.equal(await page.evaluate(()=>window.calls.mic),0);
	const sizes = [[320,568],[375,812],[640,600],[768,1024],[1111,744],[1180,820],[1440,900]];
	const presets = ["chimpland","chimpland-paper"];
	for (const id of presets) {
		await page.evaluate(id=>window.setTheme(id),id);
		// Load each script and weight explicitly. Checking only computed
		// families would also pass if a font failed and the OS filled in.
		const missing = await page.evaluate(async ()=>{
			const missing = [];
			for(const [face,text] of [
				['400 16px "Lexend Deca"', "Start talking"],
				['500 16px "Lexend Deca"', "Čas"],
				['600 16px "Lexend Deca"', "Vận tốc"],
				['700 16px "Lexend Deca"', "Review"],
				['400 24px "Reenie Beanie"', "Values"],
				['400 24px "CMU Serif"', "Recent lessons"],
				['700 24px "CMU Serif"', "Kinematics"],
			]) {
				const faces = await document.fonts.load(face, text);
				if (!faces.length || faces.some(f=>f.status!=="loaded" || (face.includes("Lexend") && f.weight!=="100 900"))) missing.push(face);
			}
			return missing;
		});
		assert.deepEqual(missing,[]);
		await page.evaluate(()=>document.fonts.ready);
		await checkType(".voice-topic",id+" home");
		for (const [width,height] of sizes) {
			await page.setViewport({width,height});
			const issues=await page.evaluate(()=>{
				const errors=[];
				const field=document.querySelector(".voice-topic");
				if (field.scrollWidth>field.clientWidth+1) errors.push("horizontal overflow");
				if (!getComputedStyle(field).fontFamily.includes("Lexend Deca")) errors.push("reading font");
				if (!getComputedStyle(field.querySelector("h1")).fontFamily.includes("Reenie Beanie")) errors.push("invitation");
				for (const button of field.querySelectorAll("button")) {
					if (button.clientWidth && button.scrollWidth>button.clientWidth+1) errors.push(button.textContent);
				}
				return errors;
			});
			assert.deepEqual(issues,[],id+" launch "+width+"×"+height+" "+issues);
		}
	}
	await page.click(".voice-launch");
	await visible(".voice-pad");
	assert.equal(await page.$(".voice-intro, .study-launch, .voice-source-picker"),null);
	await visible(".voice-tools .study-shortcut");
	await page.click(".voice-footer button");
	await visible(".waving-chimp");
	await visible(".study-launch button");
	assert.equal(await page.evaluate(()=>window.calls.mic),1);
	await page.focus(".study-launch button");
	await page.keyboard.press("Enter");
	await visible(".study-activities");
	assert.equal(await page.evaluate(()=>document.activeElement.matches(".study-panel h2")),true);
	await page.keyboard.press("Tab");
	assert.equal(await page.evaluate(()=>document.activeElement.matches("[aria-controls=study-commands]")),true);
	await page.keyboard.down("Shift");
	await page.keyboard.press("Tab");
	await page.keyboard.up("Shift");
	assert.equal(await page.evaluate(()=>document.activeElement.matches(".study-speech button")),true);
	await page.keyboard.press("Tab");
	assert.equal(await page.evaluate(()=>document.activeElement.matches("[aria-controls=study-commands]")),true);
	await page.keyboard.press("4");
	await visible(".study-quest .study-cue");
	await page.focus(".study-quest .study-secondary");
	await page.keyboard.press("Enter");
	await visible(".motion-example");
	assert.equal(await page.evaluate(()=>document.activeElement.matches(".motion-example button[aria-expanded=true]")),true);
	await page.click(".study-motion .study-row button:nth-child(2)");
	await visible(".motion-area");
	assert.equal(await page.$(".study-motion .study-primary"),null);
	assert.equal(await page.$eval(".motion-reading dd",el=>el.textContent),"60 m");
	assert.equal(await page.evaluate(()=>window.readLedger().xp),0);
	await snap("motion-example");
	await page.focus(".motion-example button");
	await page.keyboard.press("Enter");
	await page.waitForSelector(".study-motion",{hidden:true});
	assert.equal(await page.evaluate(()=>document.activeElement.matches(".study-quest button[aria-expanded=false]")),true);
	await page.evaluate(()=>window.noCards=true);
	await page.click('[aria-label="Study room home"]');
	await visible(".study-activities");
	await page.waitForFunction(()=>document.activeElement.matches('.study-activity[aria-keyshortcuts="4"]'));
	assert.equal(await page.$(".study-altitude"),null);
	await snap("empty-index");
	async function checkBookmark(label,view) {
		await visible(".study-trail:enabled");
		assert.ok(await page.$eval(".study-trail",(node,label)=>node.textContent.includes(label),label));
		await page.focus(".study-trail");
		await page.keyboard.press("Enter");
		await visible(view);
		await page.click('[aria-label="Study room home"]');
		await page.waitForFunction(()=>document.activeElement.matches(".study-trail:enabled"));
		assert.equal(await page.evaluate(()=>window.readLedger().xp),0);
	}
	await checkBookmark("Weather balloon",".study-review");
	await page.keyboard.press("1");
	await visible(".lmap-empty");
	await snap("empty-map");
	await page.click('[aria-label="Study room home"]');
	await visible(".study-activities");
	await page.keyboard.press("2");
	await visible(".study-quest .study-secondary");
	await snap("empty-recall");
	await page.evaluate(()=>window.noCards=false);
	await page.click('[aria-label="Study room home"]');
	await visible(".study-activities");
	await checkBookmark("Review now",".study-review");
	await page.keyboard.press("8");
	await visible("#study-topic");
	await page.focus("#study-topic");
	await page.keyboard.type("1 + 7");
	assert.equal(await page.$eval("#study-topic",el=>el.value),"1 + 7");
	await page.click('[aria-label="Study room home"]');
	await visible(".study-activities");
	await page.waitForFunction(()=>document.activeElement.matches('.study-activity[aria-keyshortcuts="8"]'));
	await page.keyboard.press("Escape");
	await page.waitForFunction(()=>document.activeElement.matches(".study-launch button"));
	await page.keyboard.press("Enter");
	await visible(".study-activities");
	assert.equal(await page.evaluate(()=>window.calls.mic),1);
	await page.focus(".study-speech button");
	await page.keyboard.press("Enter");
	await visible(".study-speech [data-active=true]");
	await page.focus("[aria-controls=study-commands]");
	await page.keyboard.press("Space");
	await visible("#study-commands");
	await page.keyboard.press("Escape");
	await visible("[aria-controls=study-commands][aria-expanded=false]");
	await say("Back to lesson.", "The car goes from five to twenty-five meters per second in four seconds.", "Open study room.");
	await visible(".voice-step");
	await visible(".voice-tools button[aria-label='Voice commands']");
	await page.evaluate(()=>document.fonts.ready);
	await checkType(".voice-pad","notebook");
	assert.match(await page.$eval(".voice-work .katex-html .mathnormal",el=>getComputedStyle(el).fontFamily), /KaTeX/);
	assert.equal(await page.$eval(".voice-work .katex-mathml",node=>node.clientWidth<=1),true);
	const draft = await page.$eval(".voice-work",node=>node.textContent);
	async function measure(name) {
		for (const [width,height] of sizes) {
			await page.setViewport({width,height});
			for (const id of presets) {
				const issues = await page.evaluate(id=>{
					window.setTheme(id);
					const panel = document.querySelector(".study-panel");
					const body = panel.querySelector(".study-body");
					const bounds = panel.getBoundingClientRect();
					const errors = [];
					body.scrollTop = 0;
					if (body.clientHeight < 150 || bounds.bottom > innerHeight+1 || bounds.left < -1) errors.push("panel bounds");
					for (const node of panel.querySelectorAll("button, textarea, header, footer, .study-body, .study-status, .study-speech, #study-commands, .study-number")) {
						if (!node.clientWidth) continue;
						const rect = node.getBoundingClientRect();
						if (rect.left < bounds.left-1 || rect.right > bounds.right+1 || node.scrollWidth > node.clientWidth+1)
							errors.push(node.className || node.tagName);
					}
					for (const node of panel.querySelectorAll("header button, .study-speech button")) {
						const rect = node.getBoundingClientRect();
						if (!node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))) errors.push("covered control");
					}
					const first = body.querySelector(".lmap-pick .lmap-cta, .study-activity:first-child .study-number");
					if (first && first.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom) errors.push("first activity clipped");
					body.scrollTop = body.scrollHeight;
					const last = body.querySelector(".study-activity:last-child .study-number");
					if (last && last.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom) errors.push("last activity clipped");
					body.scrollTop = 0;
					return errors;
				},id);
				assert.deepEqual(issues,[],name+" "+width+"×"+height+" "+id+" "+issues);
				if (width===1440) await checkType(".study-panel",id+" "+name);
				if (width===1440 || width===320 && id==="chimpland-paper")
					await snap(name.replace(/^[.#]/,"").replaceAll(" ","-")+"-"+id+"-"+width);
			}
		}
	}
	await visible(".study-activities");
	await measure("picker");
	async function zoomCheck(name) {
		for (const [width,height,px] of [[640,360,20],[320,568,24],[1024,768,32],[320,568,32]]) {
			await page.setViewport({width,height});
			await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:px===32?"reduce":"no-preference"}]);
			await page.evaluate(px=>document.documentElement.style.fontSize=px+"px",px);
			await settle();
			const problems = await page.$eval(".study-panel",panel=>{
				const errors = [];
				const body = panel.querySelector(".study-body");
				if (body.clientHeight<70) errors.push("No reading space");
				const jumps = body.querySelector(".plab-tabs-row .plab-index");
				if (jumps && !body.scrollTop && innerWidth===320 && jumps.getBoundingClientRect().bottom>body.getBoundingClientRect().bottom)
					errors.push("Experiment shortcuts out of reach");
				if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
					for (const animation of panel.getAnimations({subtree:true})) {
						if (animation.playState==="running" && animation.effect.getTiming().iterations===Infinity)
							errors.push(["unbounded animation",animation.animationName]);
					}
				}
				const bounds = body.getBoundingClientRect();
				if (body.scrollWidth > body.clientWidth + 1) errors.push(["Reading width",body.scrollWidth,body.clientWidth]);
				for (const control of body.querySelectorAll("button, input, textarea, select, a[href]")) {
					const r = control.getBoundingClientRect();
					if (!r.width || control.closest("[hidden]")) continue;
					if (r.left < bounds.left - 1 || r.right > bounds.right + 1 ||
						control.matches("button") && control.scrollWidth > control.clientWidth + 1)
						errors.push([control.className,Math.round(r.left),Math.round(r.right),control.scrollWidth-control.clientWidth]);
				}
				// A button can pass a width check while wrapping “Spring” as
				// “Sprin” + “g”. Check the actual text runs of the short labels.
				for (const node of body.querySelectorAll(".lmap-hills button span, .plab-tab, .plab-transport-btns button span, .teach-stamps li, .teach-bubble p")) {
					for (const part of node.childNodes) {
						if (part.nodeType!==Node.TEXT_NODE) continue;
						for (const word of part.data.matchAll(/[a-zA-Z]+/g)) {
							const range = document.createRange();
							range.setStart(part, word.index);
							range.setEnd(part, word.index + word[0].length);
							if (range.getClientRects().length>1) errors.push(["split word",word[0]]);
						}
					}
				}
				for(const node of panel.querySelectorAll("header, header h2, header button, footer, .study-speech button, #study-commands")) {
					if (!node.clientWidth) continue;
					const r = node.getBoundingClientRect();
					if (r.y < 0 || r.bottom>innerHeight+1 || r.right>innerWidth+1 || node.scrollWidth>node.clientWidth+1 ||
						(node.matches("button") && !node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))))
						errors.push([node.tagName,node.className,r.toJSON()]);
				}
				return errors;
			});
			assert.deepEqual(problems,[],name+" "+width+" "+px+"px "+JSON.stringify(problems));
			await snap(name+"-"+width+"-"+px);
			if (await page.$(".plab-transport")) {
				await page.$eval(".plab-transport", node=>node.scrollIntoView({block:"center"}));
				await settle();
				assert.ok(await page.$eval(".plab-transport-btns .plab-btn",button=>{
					button.scrollIntoView({block:"nearest"});
					const r = button.getBoundingClientRect();
					return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
				}),"playback button covered at "+width+" "+px+"px");
				await snap(name+"-transport-"+width+"-"+px);
				await page.$eval(".study-body",node=>node.scrollTop=0);
			}
		}
		await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"no-preference"}]);
		await page.evaluate(()=>document.documentElement.style.fontSize="");
		await page.setViewport({width:1440,height:900});
	}
	await zoomCheck("home-zoom");
	const views = [".lmap-topic",".study-review",".teach-game",".motion-reading",".plab",".study-quest-head",".study-desk","#study-topic"];
	for (const [index,selector] of views.entries()) {
		await say("Activity "+(index+1));
		await visible(selector);
		await measure(selector);
		await zoomCheck("activity-"+(index+1)+"-zoom");
		if (selector===".lmap-topic") {
			await page.click(".lmap-hills button:nth-of-type(2)");
			await visible(".lmap-pick button.study-secondary");
			await page.click(".lmap-pick button.study-secondary");
			await visible(".lmap-topic");
		}
		if (selector===".plab") {
			await page.focus(".plab-index button");
			await page.keyboard.press("Enter");
			assert.equal(await page.evaluate(()=>document.activeElement.matches(".plab-challenge")),true);
			await snap("lab-predict");
			await page.click(".plab > .plab-index button");
			assert.equal(await page.$eval(".plab > .plab-index button",el=>el.textContent),"Back to experiment");
			assert.equal(await page.evaluate(()=>document.activeElement.matches(".plab-stage-card")),true);
			await page.click(".plab-index button:nth-child(2)");
			assert.equal(await page.evaluate(()=>document.activeElement.matches(".plab-params")),true);
			await page.$eval(".study-body",node=>node.scrollTop=0);
			await say("Set angle to 89.", "Set time to 5.");
			await page.waitForFunction(()=>document.querySelector(".plab-apex-pin"));
			await settle();
			assert.ok(await page.$eval(".plab-svg",svg=>{
				const a=svg.querySelector(".plab-label-accel").getBBox(),v=svg.querySelector(".plab-label-v").getBBox();
				return a.x+a.width<v.x || v.x+v.width<a.x || a.y+a.height<v.y || v.y+v.height<a.y;
			}),"acceleration and velocity labels overlap near vertical motion");
			await snap("lab-steep");
			await say("Reset.");
			await say("Set angle to 15.", "Set speed to 12.");
			await page.waitForFunction(()=>document.querySelector(".plab-feedback")?.textContent.includes("12"));
			await snap("lab-angle");
			await say("Set time to 5.");
			await settle();
			await snap("lab-angle-end");
			await say("Set speed to 6.", "Set angle to 45.", "Reset.");
			await say("Don't insert this result.", "Do not add the formula.", "Predict B and reveal.");
			await visible(".plab-reveal-box");
			assert.equal(await page.$eval(".plab-xp-badge", el=>el.textContent),"0 XP");
			await snap("lab-miss");
			for (const name of ["spring","carts","forces"]) {
				await say(name);
				await visible('[data-lab="'+name+'"]');
				await page.$eval(".study-body",node=>node.scrollTop=0);
				await snap("lab-"+name);
				await say("Show commands.");
				await visible(".plab-help");
				const jump = {spring:"equilibrium",carts:"collision",forces:"release"}[name];
				assert.ok(await page.$eval(".plab-help",(node,event)=>node.textContent.includes("jump to "+event),jump));
				await say("Hide commands.");
				await page.waitForSelector(".plab-help",{hidden:true});
				await page.$eval(".study-body",node=>node.scrollTop=0);
				if (name==="forces") await zoomCheck("forces-zoom");
				if (name==="spring") {
					await say("Set damping to 1.5.", "Set time to 4.1.", "Play.");
					await page.waitForFunction(()=>document.querySelector('[data-testid="plab-time"]')?.textContent==="t = 4.19 s");
					await settle();
					assert.equal(await page.$eval('[data-testid="plab-time"]',n=>n.textContent),"t = 4.19 s");
					assert.match(await page.$eval(".plab-feedback",n=>n.textContent),/End of run/);
					await snap("lab-damped");
				}
				if (name==="carts") {
					const total = ()=>page.$eval('[data-momentum="total"]',node=>Number(node.getAttribute("width")));
					const before = await total();
					await page.click(".plab-milestone-btn");
					await page.waitForFunction(()=>document.querySelector(".plab-svg")?.textContent.includes("K lost"));
					assert.ok(Math.abs(await total()-before)<1e-6);
					await snap("lab-impact");
				}
			}
		}
		if (selector===".motion-reading") {
			await page.click(".study-motion .study-row button:nth-child(2)");
			const points = await page.$eval(".study-motion > svg",svg=>[0,.5,1].map(f=>{
				const {x,y} = new DOMPoint(79+241*f,90).matrixTransform(svg.getScreenCTM());
				return {x,y};
			}));
			await page.mouse.move(points[0].x,points[0].y);
			await page.mouse.down();
			await page.mouse.move(points[1].x,points[1].y,{steps:4});
			await page.mouse.up();
			await page.waitForFunction(()=>document.querySelector(".motion-reading dd").textContent==="20 m");
			assert.equal(await page.evaluate(()=>document.activeElement.matches('[aria-label="Graph time"]')),true);
			assert.match(await page.$eval(".study-motion .study-cue",el=>el.textContent),/20 m of signed displacement/);
			await snap("motion-drag");
			await say("Double acceleration.");
			await visible(".motion-difference");
			assert.match(await page.$eval(".motion-difference",el=>el.textContent),/2 s · \+10 m\/s/);
			await snap("motion-same-time");
			await say("Double time.");
			await page.waitForFunction(()=>document.querySelector("#motion-time").value==="0.25");
			assert.match(await page.$eval(".motion-difference",el=>el.textContent),/2 s · 0 m\/s/);
			await say("Clear comparison.");
			await page.waitForSelector(".motion-difference",{hidden:true});
			assert.equal(await page.$eval(".motion-clock strong",el=>el.textContent),"2 s","Clearing a comparison lost the selected instant");
			await say("Double acceleration.");
			await visible(".motion-difference");
			await page.focus(".study-motion > button.study-secondary");
			await page.keyboard.press("Enter");
			await page.waitForSelector(".motion-difference",{hidden:true});
			assert.equal(await page.evaluate(()=>document.activeElement.id),"motion-time","Clearing by keyboard must leave the time control usable");
			assert.equal(await page.$eval(".motion-reading dd",el=>el.textContent),"20 m");
			// Start the spoken check at a different instant. Otherwise its
			// result already matches before the queued command has arrived.
			await page.keyboard.press("Home");
			await page.waitForFunction(()=>document.querySelector("#motion-time").value==="0");
			await say("At two seconds.");
			await page.waitForFunction(()=>document.querySelector("#motion-time").value==="0.5");
			await page.keyboard.press("ArrowRight");
			await page.waitForFunction(()=>document.querySelector("#motion-time").value==="0.502");
			await page.keyboard.press("End");
			await page.waitForFunction(()=>document.querySelector(".motion-reading dd").textContent==="60 m");
			await say("Halve time.");
			await visible(".motion-reading + .motion-reading");
			assert.deepEqual(await page.$$eval(".motion-reading dd",nodes=>nodes.map(node=>node.textContent)),
				["60 m","25 m/s","5 m/s²","20 m","15 m/s","5 m/s²"]);
			assert.match(await page.$eval(".motion-difference",el=>el.textContent),/shorter run has ended/);
			await snap("motion-comparison");
		}
		await say("What can I say?");
		await visible(selector===".plab" ? ".plab-help" : "#study-commands");
		if (selector===".study-desk") {
			await measure("desk guide");
			await zoomCheck("desk-guide-zoom");
			await say("Add line mass equals five kilograms.", "Stop camera.", "Quiz me on this page.", "Stop camera.", "Show answer.");
			await visible(".desk-round .study-cue");
			await measure("paper quiz");
		}
		if (selector==="#study-topic") {
			await say("Why do the planets.", "Orbit the sun.");
			await page.waitForFunction(()=>document.querySelector("#study-topic")?.value==="Why do the planets Orbit the sun");
			await say("Clear topic.");
			await page.waitForFunction(()=>document.querySelector("#study-topic")?.value==="");
		}
		if (selector===".study-quest-head") {
			// A wrong answer, two successes and a recovery. Exercise native
			// button activation, batched voice finals, persistence and reopen.
			await page.focus('[data-testid="review-option-A"]');
			assert.equal(await page.$(".study-flight-work"),null);
			await page.keyboard.press("Enter");
			await visible('[data-testid="review-feedback"]');
			assert.equal(await page.evaluate(()=>document.activeElement.matches('[data-testid="review-next-btn"]')),true);
			assert.equal(await page.evaluate(()=>{
				const button = document.activeElement;
				const box = button.getBoundingClientRect();
				return button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
			}),true);
			assert.match(await page.$eval('[data-testid="review-explanation"]',el=>el.textContent),/constant speed/);
			assert.match(await page.$eval(".study-flight-work p",el=>el.textContent),/seconds cancel/);
			await snap("balloon-reteach");
			await page.evaluate(()=>window.setTheme("chimpland"));
			await settle();
			await snap("balloon-reteach-dark");
			await page.setViewport({width:320,height:568});
			await page.$eval(".study-flight-work",node=>node.scrollIntoView({block:"center"}));
			await settle();
			await snap("balloon-reteach-compact");
			await page.setViewport({width:1440,height:900});
			await page.evaluate(()=>window.setTheme("chimpland-paper"));
			await settle();
			await page.keyboard.press("Enter");
			await visible('[data-card-id="local:sky:wind"]');
			await page.keyboard.press("a");
			await visible('[data-testid="review-feedback"]');
			await snap("balloon-wind");
			await say("Next card.", "Answer D.");
			await visible('[data-card-id="local:sky:gust"] .study-flight-work');
			await snap("balloon-gust");
			await say("Next card.");
			await visible('[data-card-id="local:sky:rise"]');
			assert.equal(await page.$eval('[data-testid="review-origin-badge"]',el=>el.textContent),"Retry");
			await say("Submit answer C.", "Next card.");
			await visible('[data-phase="summary"]');
			assert.equal(await page.$eval('[data-testid="review-accuracy"]',el=>el.textContent),"2/3");
			assert.equal(await page.$eval('[data-testid="review-round-points"]',el=>el.textContent),"+25 pts");
			const ledger = await page.evaluate(()=>window.readLedger());
			assert.equal(ledger.xp,25);
			assert.equal(ledger.records["local:sky:rise"].attempts,2);
			assert.equal(ledger.records["local:sky:rise"].interval,8*3600_000);
			assert.doesNotMatch(JSON.stringify(ledger),/balloon|60 m|steady|velocity/i);
			await snap("balloon-summary");
			await say("Back to study room.");
			await visible('[role="progressbar"][aria-valuenow="25"][aria-valuemax="30"]');
			await snap("earned");
			await page.keyboard.press("6");
			await visible('[data-phase="caught-up"]');
			await snap("balloon-reopened");
			await page.focus('[data-phase="caught-up"]');
			await page.keyboard.press("Enter");
			await visible('[data-phase="active"]');
			await say("Show answer.");
			await visible('[data-testid="review-feedback"]');
			await say("Next card.");
			await visible('[data-phase="active"][data-graded="false"]');
			assert.equal(await page.evaluate(()=>window.readLedger().xp),25);
		}
		await say("Back to study room.");
		await visible(".study-activities");
	}
	await page.evaluate(()=>{window.storageDown=true;window.lessonsDown=true;});
	await say("Back to lesson.", "Open study room.");
	await visible(".study-warning");
	await visible(".study-activities");
	assert.equal(await page.$(".study-trail"),null);
	assert.doesNotMatch(await page.$eval(".study-panel",el=>el.textContent),/0 XP|First challenge/);
	await page.evaluate(()=>{window.storageDown=false;});
	await page.click(".study-warning button");
	await visible('[role="progressbar"][aria-valuenow="25"]');
	await say("Activity two.", "Submit answer C.");
	await visible(".study-quest .study-secondary");
	assert.match(await page.$eval(".study-panel",el=>el.textContent),/Couldn’t load your lessons/);
	assert.equal(await page.$(".study-review"),null);
	assert.equal(await page.evaluate(()=>window.readLedger().xp),25);
	assert.doesNotMatch(await page.$eval(".study-panel",el=>el.textContent),/No completed quizzes/);
	await snap("recall-unavailable");
	await page.evaluate(()=>{window.lessonsDown=false;});
	await say("Back to study room.");
	await visible(".study-activities");
	await page.click(".study-speech button");
	await visible(".study-speech [data-active=false]");
	await page.keyboard.press("Escape");
	await page.waitForSelector(".study-panel",{hidden:true});
	assert.equal(await page.$eval(".voice-work",node=>node.textContent),draft);
	assert.equal(await page.$(".voice-intro, .study-launch, .voice-source-picker"),null);
	await page.click("[aria-label='Return to typing']");
	await visible(".voice-source-picker");
	await page.select("select[aria-label='Speech recognition']","deepgram");
	await page.click(".study-launch button");
	await visible(".study-speech button[aria-label*='cloud']");
	assert.deepEqual(await page.evaluate(()=>window.calls),{posts:0,submits:0,mic:2,camera:0});
	await page.keyboard.press("Escape");
	await page.waitForSelector(".study-panel",{hidden:true});
	await page.click(".voice-source-picker button");
	await visible(".voice-pad");
	await page.click(".voice-clear");
	await settle();
	for (const line of ["Initial velocity is -2.52 meters per second.", "Final velocity is -0.9 meters per second.",
		"Time is 0.001234 seconds.", "Graph my motion."]) {
		await say(line); await settle();
	}
	await visible(".study-motion > svg");
	for (const [width,height,zoom] of [[320,568,24],[320,568,32],[1440,900,16]]) {
		await page.setViewport({width,height});
		await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom+"px",zoom);
		await settle();
		const ticks = await page.$eval(".study-motion > svg",svg=>{
			const labels = [...svg.querySelectorAll("text")];
			const view = svg.viewBox.baseVal;
			const valid = labels.some(node=>node.textContent.startsWith("-")) && labels.every((node,i)=>{
				const box=node.getBBox();
				return box.x>=0 && box.x+box.width<=view.width && box.y>=0 && box.y+box.height<=view.height &&
					labels.slice(i+1).every(other=>{
						const next = other.getBBox();
						return box.x+box.width<=next.x || next.x+next.width<=box.x ||
							box.y+box.height<=next.y || next.y+next.height<=box.y;
					});
			});
			return valid ? [] : labels.map(node=>{
				const {x,y,width,height}=node.getBBox();
				return [node.textContent,x,y,width,height];
			});
		});
		assert.deepEqual(ticks,[],"all tick labels including signs and units must fit the graph "+JSON.stringify(ticks));
		await snap("signed-displacement-"+width+"-"+zoom);
	}
	await say("Back to lesson.");
	await page.waitForSelector(".study-panel",{hidden:true});
	await page.click(".voice-clear");
	await settle();
	for (const line of ["Initial velocity is 10 meters per second.","Final velocity is -10 meters per second.","Time is 5 seconds.","Graph my motion."]) {
		await say(line); await settle();
	}
	await visible(".study-motion > button.study-secondary");
	await page.click(".study-motion > button.study-secondary");
	assert.deepEqual(await page.$$eval(".motion-reading dd",nodes=>nodes.map(n=>n.textContent)),["12.5 m","0 m/s","-4 m/s²"]);
	await say("Show velocity.","At five seconds.");
	await page.waitForFunction(()=>document.querySelector(".study-motion .study-cue")?.textContent.includes("0 m of signed displacement"));
	await snap("motion-reversal");
	assert.deepEqual(errors,[]);
	console.log("All eight activities and font checks passed in both themes at "+sizes.length+" sizes. Keyboard capture, controls and mic access at 20/24/32px, loading failures and draft isolation passed. Offline quest 2/3, worked diagrams, one retry, 25 XP, 8h schedule, reopen and early practice passed.");
} finally {
	await browser?.close();
	rmSync(home,{recursive:true,force:true});
}

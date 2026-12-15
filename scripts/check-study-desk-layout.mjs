// Run with node scripts/check-study-desk-layout.mjs. This isolated component
// receives only a canvas video track. No native media API, server or profile.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";
import { captureStudy } from "./study-layout-capture.mjs";

const root = resolve(import.meta.dirname, "..");
const css = readFileSync(join(root, "components/study/study.css"), "utf8");
const {outputFiles} = await build({
	stdin: {
		resolveDir:root, loader:"tsx",
		contents:`
			import {createRoot} from "react-dom/client";
			import {useState} from "react";
			import {DeskCoach} from "./components/study/desk";
			let id = 0;
			function Fixture() {
				const [command,setCommand] = useState(null);
				window.say = text=>setCommand({text,id:++id});
				return <DeskCoach command={command} queuedThrough={id} onInsert={text=>window.inserted=text}/>;
			}
			createRoot(document.querySelector(".study-body")).render(<Fixture/>);
		`,
	},
	plugins:[{name:"desk-math", setup(builder) {
		builder.onLoad({filter:/\/src\/core\/index\.ts$/},()=>({
			contents:'export {formatVoiceWork, joinVoiceMath, originalUnit, reviseMotion, spokenScalar} from "./voice-math.ts"; export {parseVariableTarget as voiceVariable} from "./voice-math/parser.ts";',
			resolveDir:join(root,"src/core"),loader:"ts",
		}));
	}}],
	bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},
});

const home = mkdtempSync(join(tmpdir(),".desk-layout-"));
let browser;
try {
	browser = await puppeteer.launch({
		executablePath: process.env.LH_TEST_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		headless:true, userDataDir:join(home,"profile"), env:{PATH:process.env.PATH, HOME:home, TMPDIR:home},
		args:["--disable-background-networking","--disable-sync","--no-first-run","--disable-default-apps"],
	});
	const page = await browser.newPage();
	await page.setOfflineMode(true);
	const errors = [];
	page.on("pageerror",error=>errors.push(error.message));
	await page.setContent(`<!doctype html><html><head><style>
		* { box-sizing:border-box; margin:0; padding:0; }
		button { font:inherit; color:inherit; background:none; border:none; }
		:root { color-scheme:light; --background:#fafafa; --foreground:#242424; --card:#fff; --border:#ddd; --muted-foreground:#737373; }
		.dark { color-scheme:dark; --background:#141414; --foreground:#e6e6e6; --card:#1c1c1c; --border:#434343; --muted-foreground:#8d8d8d; }
		body { display:flex; height:100vh; justify-content:end; --font-ui:monospace; --font-prose:system-ui; }
		${css}
	</style></head><body><aside class="study-panel"><header><button>‹</button><h2>Desk Coach</h2><span>35 XP</span><button>×</button></header>
	<div class="study-body"></div><footer>Say “stop camera” or “back to lesson”</footer>
	</aside></body></html>`);
	await page.evaluate(()=>{
		window.starts = window.sends = window.reads = 0;
		window.changes = [];
		new MutationObserver(()=>{
			const status = document.querySelector(".study-desk .study-note[role=status]")?.textContent;
			if (status && window.changes.at(-1)!==status) window.changes.push(status);
		}).observe(document.body,{subtree:true,childList:true,characterData:true});
		window.fetch = async()=>{window.sends++;throw Error("Offline");};
		Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async options=>{
			if (options.audio !== false) throw Error("Unexpected audio request");
			window.starts++;
			const paper = document.createElement("canvas");
			paper.width = 800; paper.height = 600;
			const ctx = paper.getContext("2d");
			const draw = ()=>{
				ctx.fillStyle = "#fff";
				ctx.fillRect(0,0,800,600);
				ctx.fillStyle = "#222";
				ctx.font = "48px serif";
				ctx.fillText("m = 2 kg",70,200);
				ctx.fillText("a = 3 m/s²",70,360);
			};
			draw();
			const stream = paper.captureStream(8);
			window.track = stream.getVideoTracks()[0];
			const timer = setInterval(()=>window.track.readyState==="ended" ? clearInterval(timer) : draw(),150);
			return stream;
		}}});
		window.lhVoice = {readPage:async(bytes)=>{
			if (!(bytes instanceof Uint8Array) || bytes.length < 100) throw Error("Missing canvas frame");
			window.reads++;
			return {lines:["Synthetic page", "m = 2 kg", "a = 3 m/s²", "W".repeat(240)],confidence:.87,lineConfidence:[1,.95,.55,.98]};
		}};
	});
	await page.addScriptTag({content:outputFiles[0].text});
	await page.waitForSelector(".study-primary:enabled");
	const say = text=>page.evaluate(phrase=>window.say(phrase),text);
	const sizes = [[320,568],[375,812],[410,820],[768,1024],[1111,744],[1180,820],[1440,900]];
	async function check(phase) {
		for (const [width,height] of sizes) {
			await page.setViewport({width,height});
			for (const dark of [false,true]) {
				const problems = await page.evaluate(useDark=>{
					document.documentElement.classList.toggle("dark",useDark);
					const viewport = document.querySelector(".study-body");
					viewport.scrollTop = 0;
					const bounds = viewport.getBoundingClientRect();
					const issues = [];
					for (const el of viewport.querySelectorAll("*")) {
						if (!(el instanceof HTMLElement) || !el.clientWidth) continue;
						const rect = el.getBoundingClientRect();
						if (el.scrollWidth > el.clientWidth+1 || rect.left < bounds.left-1 || rect.right > bounds.right+1) issues.push(el.className || el.tagName);
					}
					const primary = viewport.querySelector(".study-primary");
					if (window.starts === 0 && primary.getBoundingClientRect().bottom>bounds.bottom) issues.push("first action hidden");
					viewport.scrollTop = viewport.scrollHeight;
					const stop = viewport.querySelector(".study-camera-live button");
					if (stop && (stop.getBoundingClientRect().top < bounds.top || stop.getBoundingClientRect().bottom>bounds.bottom)) issues.push("stop out of view");
					const last = Array.from(viewport.querySelectorAll("button")).at(-1);
					if (last && last.getBoundingClientRect().bottom > bounds.bottom+1) issues.push("unreachable final action");
					return issues;
				},dark);
				assert.deepEqual(problems,[],phase+" "+width+"×"+height+(dark ? " dark":" light"));
				if (width===320 && !dark || width===1440 && dark) {
					await page.$eval(".study-body",node=>node.scrollTop=0);
					await captureStudy(page,"desk-"+phase.replaceAll(" ","-")+"-"+width);
				}
			}
		}
	}
	await check("off");
	assert.equal(await page.evaluate(()=>window.starts),0);
	await say("Start camera.");
	await page.waitForSelector(".desk-line small[data-low=true]",{timeout:6000}).catch(async error=>{
		console.error(await page.evaluate(()=>({changes:window.changes,starts:window.starts, reads:window.reads,
			track:window.track?.readyState, width:document.querySelector("video")?.videoWidth})),errors);
		throw error;
	});
	await check("automatic scan");
	await page.focus(".desk-line:nth-child(2)");
	await page.keyboard.press("Enter");
	await page.waitForSelector(".desk-line[aria-pressed=true]");
	await say("Insert selected.");
	await page.waitForFunction(()=>window.inserted === "m = 2 kg");
	await say("Model quiz.");
	await page.waitForSelector(".desk-preview");
	assert.equal(await page.$eval(".desk-preview",el=>el.textContent),"m = 2 kg");
	await check("consent");
	await say("Cancel.");
	await page.waitForSelector(".desk-preview",{hidden:true});
	await say("Quiz me on this page.");
	await page.waitForSelector(".desk-round");
	await check("quiz");
	await say("Show answer.");
	await page.waitForSelector(".desk-round .study-cue");
	await check("reveal");
	await say("Back to page.");
	await page.waitForSelector(".desk-line");
	await say("Edit page.");
	await page.waitForSelector("#study-reading");
	await check("keyboard edit");
	await page.focus("#study-reading");
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	await page.keyboard.type("Time = 3 s");
	await say("Save edits.");
	await page.waitForFunction(()=>document.querySelector(".desk-lines")?.textContent.includes("Time = 3 s"));
	await page.focus(".desk-sheet .study-primary");
	await page.keyboard.press("Enter");
	await page.waitForFunction(()=>document.activeElement.matches(".desk-round .study-primary"));
	await page.keyboard.press("Enter");
	await page.waitForFunction(()=>document.activeElement.matches(".desk-round .study-row .study-primary"));
	await page.focus(".desk-round .study-quest-head button");
	await page.keyboard.press("Enter");
	await page.waitForFunction(()=>document.activeElement.matches(".desk-sheet .study-primary"));
	assert.deepEqual(await page.evaluate(()=>[window.starts,window.reads,window.sends,window.track.readyState]),[1,1,0,"ended"]);
	assert.deepEqual(errors,[]);
	console.log("Desk Coach fits "+sizes.length+" sizes in both themes. Synthetic auto scan, selection, consent, quiz, release and typing passed.");
} finally {
	await browser?.close();
	rmSync(home,{recursive:true,force:true});
}

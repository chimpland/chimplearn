// Real home, reader and question components in an offline synthetic lesson.
// LH_LAYOUT_OUTPUT optionally retains snapshots. No server, profile or device.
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
	compiled.css, read("app/voice.css"), read("components/study/study.css"), read("app/chimpland.css"), read("app/preferences.css"), read("components/study/diagrams.css"), read("app/lesson.css"), read("app/answer.css"),
	read("app/tutorial.css"),
].join("\n").replace(/url\(["']?(\/fonts\/[\w.-]+)["']?\)/g, (_, file) => embed("public" + file));

const { outputFiles } = await build({
	stdin: { resolveDir: root, loader: "tsx", contents: String.raw`
		import {useRef, useState} from "react";
		import {createRoot} from "react-dom/client";
		import {themeVars, resolveTheme} from "./src/core/themes";
		import {VoiceSession} from "./components/voice-session";
		import {InteractionLayersProvider} from "./components/interaction-layers";
		import {VoiceField} from "./components/voice-field";
		import {LessonModeSwitch} from "./components/voice-landing";
		import {StudyRoom} from "./components/study/studio";
		import {blankProgress} from "./components/study/data";
		import {LessonOutline, ReadingSwitch, useLessonReader} from "./components/lesson-reader";
		import {lessonComponents} from "./components/lesson-terms";
		import {TopBar} from "./components/top-bar";
		import {PhaseChip} from "./components/phase-divider";
		import {MessageResponse} from "./components/ai-elements/message";
		import {QuestionDock} from "./components/question-dock";
		import {AnsweredCard} from "./components/answered-card";
		import {SideExample} from "./scripts/answer-workspace-fixture.jsx";
		import {MeasuredAnswer} from "./scripts/answer-workspace-fixture.jsx";
		import {TeachingFixture} from "./scripts/teaching-fixture.jsx";
		let editor;
		window.calls = {starts:0, sends:0, requests:0, opened:""};
		window.lhVoice = {studyProgress: async event => {
			if (event !== undefined) { window.calls.requests++; throw Error("Unexpected progress write"); }
			return blankProgress();
		}};
		window.theme = id => {
			const theme = resolveTheme(id);
			const html = document.documentElement;
			html.className = theme.mode;
			html.dataset.lhTheme = id;
			for (const [key, value] of Object.entries(themeVars(theme.colors,theme.mode))) html.style.setProperty(key, value);
		};
		window.fetch = async (path, opts) => {
			// The real answer dock reads the catalog and session selection for its status bar.
			if (document.querySelector("[data-example-fixture]") && (opts?.method ?? "GET")==="GET") {
				if (path==="/api/settings") return Response.json({settings:null});
				if (path==="/api/chats/example") return Response.json({});
				if (path==="/api/models") return Response.json({models:[],providers:[],defaults:null,rolePins:{},slots:{strong:null,cheap:null,vision:null}});
			}
			if (path !== "/api/chats" || opts?.method === "POST") { window.calls.requests++; throw Error("Unexpected request"); }
			return Response.json({chats:["Force and motion","Conservation of momentum in two dimensions",
				"A very long lesson title about free fall, acceleration and the difference between average and instantaneous velocity"]
				.map((title, i)=>({title, id:"id-"+i, updatedAt:"2026-09-0"+(4-i)+"T16:00:00Z"}))});
		};
		window.say = line => editor.final(line);
		window.partial = line => editor.partial(line);
		const lesson = [
			"# Following momentum through a collision",
			"Consider **momentum**. Two carts bump into one another. During the collision, the first cart slows, and the second cart speeds up. Where did the first cart’s momentum go?",
			"## Choose the system",
			"Treat both carts as one system. The push from one cart on the other is internal. Each cart’s **momentum** can change even as the total stays fixed.",
			"> [!IMPORTANT]\n> **Check the units.** A velocity component becomes momentum only after you multiply it by the mass.",
			"## Work along one axis",
			"Take right as positive. The first cart has mass $2\\,\\text{kg}$ and moves at $3\\,\\text{m/s}$. The other cart has mass $1\\,\\text{kg}$ and starts at rest.",
			"$$\np_{x,i} = m_A v_{Ax,i} + m_B v_{Bx,i} = 6\\,\\text{kg}\\cdot\\text{m/s}\n$$",
			"| Cart | Initial momentum | Final momentum |\n|---|---|---|\n| A | $6$ | $4$ |\n| B | $0$ | $2$ |\n| Total | $6$ | $6$ |",
			"## Check the result",
			"The carts stick together, so they move at the same speed after the collision. The total mass is $3\\,\\text{kg}$. Dividing the initial momentum by this mass gives $2\\,\\text{m/s}$ to the right.",
			"## Try it again",
			"Imagine the second cart was initially moving to the left. What changes in your momentum equation?",
			"For ten carts the sum is $p_x = " + Array.from({length:10},(_,i)=>"m_" + i + "v_{" + i + "x}").join(" + ") + "$.",
			"One unbreakable term: $\\text{"+ "momentum".repeat(10) +"}$.",
			"Check your units in code with \x60momentum_x = sum(mass_kg[j] * velocity_x_mps[j] for j in range(10))\x60.",
		].join("\n\n");
		function Fixture() {
			const [view, change] = useState("home");
			const [mode, setMode] = useState("teach");
			const [active, set] = useState(false);
			const [value, write] = useState("");
			const [viewport, setViewport] = useState(null);
			const context = useRef(null);
			context.current = {scrollRef:{current:viewport}, stopScroll(){}};
			const reader = useLessonReader("lesson", null, viewport, context);
			window.view = change;
			window.draft = value;
			window.listen = () => set(true);
			window.startCase = (name, live) => { change("case-"+name); set(live); };
			const stop = () => { editor?.end(); set(false); };
			const mic = {
				active, phase:active ? "recording" : "idle", speechSource:"mac", destinationId:"main",
				cancel:stop, stop, toggle:()=>{window.calls.starts++; set(true);},
				claimVoice:target=>{editor=target; return ()=>{editor=null;};},
			};
			const submit = () => {window.calls.sends++;};
			const long = view === "long";
			const question = {
				question:"A cart loses momentum during a collision. Which way does its momentum change if it travels east and slows down?",
				type:"check", mode:"single-select", nodeId:"a", explanation:"Westward change.", correctAnswer:"West",
				options:["North","West","South","East"].map(value=>({value, label:long ? value + ". " +
					"A deliberately longer alternative testing how the scroll area behaves with many lines of reasoning, acceleration and change of direction.".repeat(2) : value})),
			};
			return <div style={{display:"flex",height:"100dvh"}}><StudyRoom path="/chat/fixture"><div style={{position:"relative",minWidth:0,flex:1}}>
				<VoiceSession recorder={mic} targetKey={view} chatId={view} navigateLesson={view==="read" ? reader.navigate : undefined}>
					{view.startsWith("case-") ? <MeasuredAnswer key={view} kind={view.slice(5)} submit={submit}/>
					: view.startsWith("teach-") ? <TeachingFixture key={view} kind={view.slice(6)}/>
					: view==="side" ? <SideExample/>
					: view==="miss" ? <main data-session-surface="" className="mx-auto max-w-[44rem] px-3 py-5">
						<AnsweredCard answer={{kind:"quiz",tool:"quiz",questionType:"check",questionText:question.question,
							options:question.options.map(({label},i)=>({index:i+1,label})),
							answers:[{index:4,label:"East",value:"East"}],correctIndices:[2],
							correct:false,dontKnow:false,confidence:85,thinking:"It still moves east, so the change must be east.",
							explanation:"Take east as positive. If momentum falls from $+6$ to $+2$ in kg·m/s, the change is $2-6=-4$ kg·m/s. The cart still moves east, but the change points west.",
							answeredAt:"2026-01-01T12:00:00Z"}}/>
					</main>
					: view==="home" ? <div className="voice-home"><div className="mx-auto w-full max-w-[46rem] px-4">
						<VoiceField kind="topic" value={value} onChange={write} onResume={url=>window.calls.opened=url} onSubmit={submit}
							modeSwitch={<LessonModeSwitch mode={mode} onChange={setMode} disabled={false}/>}
							composerControls={<div data-testid="stats-bar" className="flex justify-end px-3 pt-2 text-xs text-muted-foreground">Model</div>}>
							{draft => <form data-attachment-composer="" className="flex items-end gap-1.5 rounded-2xl border bg-card p-1.5">
								<input value={draft.value} onChange={e => draft.onValueChange(e.target.value)} className="lh-input min-w-0 flex-1 px-2.5 py-2" placeholder="What do you want to learn?"/>
								<button className="size-10 rounded-md bg-primary text-primary-foreground" disabled>↵</button>
							</form>}
						</VoiceField>
					</div></div> : view==="read" ? <main data-session-surface="" data-reading-view={reader.reading || undefined}>
						<TopBar sidebarToggle={false} companionReveal={<span hidden data-right-panel-reveal=""/>}>
							<strong data-plugin-chrome-title="" className="font-title min-w-4 truncate">Momentum and impulse</strong>
							<div className="flex-1"/><ReadingSwitch {...reader}/><PhaseChip phase="teach"/>
						</TopBar>
						<div className="relative" style={{height:"calc(100dvh - 60px)"}}>
							<div ref={setViewport} className="h-full overflow-y-auto" id="transcript">
								<div className="lh-transcript-column mx-auto w-full px-6 pt-4">
									<div className="lh-source-passage"><MessageResponse components={lessonComponents()}>{lesson}</MessageResponse></div>
									<div style={{height:"80vh"}}/>
								</div>
							</div>
							<LessonOutline viewport={viewport} context={context} bottom={20} reading={reader.reading} sectionSlot={reader.sectionSlot}/>
							<div style={{position:"absolute",bottom:0,left:0}}><VoiceField kind="message" value={value} onChange={write} onSubmit={submit}><span/></VoiceField></div>
						</div>
					</main> : <main data-answer-workspace="" style={{margin:"1rem","--dock-max-h":"calc(100dvh - 10rem)"}}>
						<QuestionDock key={view} toolName="quiz" input={question} toolCallId="quiz" expanded onExpand={()=>{}} onSubmit={submit}/>
					</main>}
				</VoiceSession>
			</div></StudyRoom></div>;
		}
		window.theme("chimpland-paper");
		createRoot(document.querySelector("#fixture")).render(<InteractionLayersProvider><Fixture/></InteractionLayersProvider>);
	` },
	plugins: [{name:"no-server-runtime",setup(b) {
		b.onResolve({filter:/^node:crypto$/}, () => ({path:"crypto", namespace:"shim"}));
		b.onLoad({filter:/.*/, namespace:"shim"}, () => ({contents:"export const createHash=()=>{throw Error('unexpected hashing')}; export const randomBytes=createHash;"}));
	}}],
	write:false, bundle:true, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
});
const home = mkdtempSync(join(tmpdir(),"chimplearn-layout-"));
const output = process.env.LH_LAYOUT_OUTPUT;
if (output) mkdirSync(output,{recursive:true});
let browser;
try {
	browser = await puppeteer.launch({
		executablePath:process.env.LH_TEST_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		userDataDir:join(home,"profile"), headless:true, env:{PATH:process.env.PATH, HOME:home, TMPDIR:home},
		args:["--disable-background-networking","--disable-sync","--no-first-run","--disable-default-apps"],
	});
	const page = await browser.newPage();
	await page.setOfflineMode(true);
	page.setDefaultTimeout(5000);
	const errors = [];
	page.on("request",req=>{ if (/^https?:/.test(req.url())) errors.push("External request"); });
	page.on("pageerror", e => {errors.push(e.message); console.error(e.stack);});
	await page.setContent("<!doctype html><html><head><style>" + styles + "</style></head><body><div id='fixture'></div></body></html>");
	await page.evaluate(() => {
		window.process={env:{NODE_ENV:"production"}};
		Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async ()=>{
			window.calls.requests++; throw Error("Unexpected device call");
		}}});
	});
	await page.addScriptTag({content:outputFiles[0].text});
	const wait = () => page.evaluate(async () => {await document.fonts.ready; await new Promise(r => requestAnimationFrame(()=>requestAnimationFrame(r)));});
	async function size(width, height) { await page.setViewport({width,height}); await wait(); }
	async function snap(name) {
		await page.mouse.move(1,1);
		await wait();
		assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1), true, name+" exceeded viewport");
		if (output) await page.screenshot({path: join(output,name+".png")});
	}
	await page.waitForSelector(".voice-recent button");
	await size(988,820);
	await page.evaluate(()=>window.view("teach-motion"));
	const motion = '[data-example="motion"]';
	const invitation = '[data-testid="teach-check-reveal"]';
	await page.waitForSelector(motion);
	await page.waitForSelector(invitation);
	const reading = () => page.$eval(".cl-readout",el=>el.innerText);
	await page.click(motion+" button:first-child");
	assert.match(await reading(),/Moving right.*8 m.*2 m\/s/s);
	await page.click(motion+" button:last-child");
	assert.match(await reading(),/Moving left.*8 m.*−2 m\/s/s);
	await page.focus(motion+" button:nth-child(2)");
	await page.keyboard.press("Enter");
	assert.match(await reading(),/At rest.*9 m.*0 m\/s/s);
	await snap("teaching-turn");
	await page.focus(invitation);
	await page.keyboard.press("F6");
	assert.ok(await page.$eval(motion+" input",el=>el===document.activeElement));
	await page.keyboard.press("ArrowRight");
	assert.match(await reading(),/Moving left/);
	const chosen = await reading();
	await page.keyboard.press("Tab");
	assert.ok(await page.$eval(motion+" button:first-child",el=>el===document.activeElement));
	await page.keyboard.press("Escape");
	assert.ok(await page.$eval(invitation,el=>el===document.activeElement));
	await page.keyboard.press("Enter");
	const answerBox = '[data-answer-editor] [data-file-path-input]';
	await page.waitForSelector(answerBox);
	await page.evaluate(()=>window.deliverDemo());
	await wait();
	const tutorMedia = '[data-example], [data-testid="md-mermaid"], [data-testid="visual-card"], [data-testid="demo-iframe"]';
	assert.equal(await page.$(tutorMedia),null);
	assert.ok(await page.$(".lh-source-passage .katex"));
	await page.click(answerBox);
	await page.keyboard.type("15 m. Velocity is negative, so it moves left.");
	assert.equal(await page.$(tutorMedia),null);
	await snap("teaching-unaided");
	await page.keyboard.press("Enter");
	await page.waitForSelector(motion);
	assert.equal(await reading(),chosen);
	assert.equal(await page.$$eval(tutorMedia,els=>els.length),4);
	await page.evaluate(()=>{window.theme("chimpland");window.view("teach-line");document.documentElement.style.fontSize="22px";});
	await size(365,770);
	const line = '[data-example="line"] input';
	await page.waitForSelector(line);
	await page.keyboard.press("F6");
	assert.ok(await page.$eval(line,el=>el===document.activeElement));
	await page.keyboard.press("Home");
	assert.match(await reading(),/−4, −7/);
	await page.keyboard.press("End");
	assert.match(await reading(),/4, 9/);
	await snap("teaching-slope");
	await page.evaluate(()=>{window.theme("chimpland-paper");document.documentElement.style.fontSize="";window.view("home");});
	await page.waitForSelector(".voice-recent button");
	assert.equal(await page.$(".sample-lesson, .sample-pointer, [role=dialog]"),null);
	await page.focus('[data-testid="open-sample"]');
	await page.keyboard.press("Enter");
	assert.equal(await page.evaluate(()=>window.calls.opened),"/chat/sample/banana");
	assert.equal(await page.evaluate(()=>window.calls.sends+window.calls.requests+window.calls.starts),0);
	assert.equal(await page.$(".notebook-example"), null);
	for (const theme of ["chimpland-paper","chimpland"]) {
		await page.evaluate(theme=>window.theme(theme),theme);
		for (const [w,h] of [[375,720],[1024,768],[1440,900]]) {
			await size(w,h);
			assert.equal(await page.$eval(".voice-home", el=>el.scrollWidth<=el.clientWidth), true);
			assert.equal(await page.evaluate(()=>document.querySelector('[data-testid="stats-bar"]').nextElementSibling.matches(".voice-recent")), true);
			await snap("home-"+theme+"-"+w);
		}
	}
	assert.equal(await page.evaluate(()=>window.calls.starts),0);
	await page.evaluate(()=>window.theme("chimpland-paper"));
	await size(1024,768);
	assert.equal(await page.$(".cl-short"), null);
	assert.ok(await page.$(".voice-source-picker .study-launch"));
	assert.equal(await page.evaluate(()=>window.calls.sends+window.calls.requests), 0);
	await size(320,568);
	await page.evaluate(()=>document.documentElement.style.fontSize="24px");
	await page.click('.voice-source-picker button:not([data-testid="open-sample"])');
	await page.waitForSelector(".voice-pad");
	await page.click('[aria-label="Voice commands"]');
	await wait();
	assert.ok(await page.$eval(".voice-help",el=>el.scrollWidth<=el.clientWidth+1));
	await page.click('[aria-label="Return to typing"]');
	await page.evaluate(()=>document.documentElement.style.fontSize="");
	await size(1440,900);
	await page.click(".voice-recent button:nth-of-type(2)");
	assert.equal(await page.evaluate(()=>window.calls.opened), "/chat/id-1");
	await page.click(".voice-launch");
	await page.waitForSelector(".voice-pad");
	assert.equal(await page.$(".voice-intro,.voice-recent,.voice-source-picker"),null);
	await page.click(".voice-footer button");
	await page.evaluate(()=>window.view("read"));
	await page.waitForSelector(".lesson-outline");
	for (const theme of ["chimpland","chimpland-paper"]) {
		await page.evaluate(theme=>window.theme(theme),theme);
		await size(1460,900);
		assert.equal(await page.$$eval(".lesson-outline button", buttons=>buttons.length),5);
		assert.equal(await page.$eval(".lh-transcript-column", col=>col.clientWidth<=800),true);
		assert.ok(await page.$('[data-testid="md-table"]'));
		assert.ok(await page.$('[data-testid="md-callout"]'));
		assert.ok(await page.$(".katex-display"));
		await snap("reader-"+theme);
		assert.equal(await page.$$eval(".cl-term", nodes=>nodes.length),1);
		assert.equal(await page.$eval(".cl-term", node=>node.closest("p").textContent.startsWith("Consider")),true);
		await page.hover(".cl-term");
		await page.waitForSelector('[role="tooltip"]');
		await page.focus(".cl-term");
		await page.keyboard.press("Escape");
		await page.waitForSelector('[role="tooltip"]', {hidden:true});
		await size(430,710);
		await page.waitForSelector(".lesson-outline", {hidden:true});
		assert.equal(await page.$eval("#transcript", el=>el.scrollWidth<=el.clientWidth+1),true);
		// Long sums and code can break across lines. A single indivisible
		// math term needs a local scroller without moving the entire lesson.
		const measures = await page.evaluate(()=>{
			const passage = document.querySelector(".lh-source-passage");
			const sum = [...passage.querySelectorAll(".katex")].find(node=>node.closest("p")?.textContent.includes("For ten carts"));
			const code = passage.querySelector('[data-streamdown="inline-code"]');
			const long = [...passage.querySelectorAll(".katex")].find(node=>node.textContent.includes("momentummomentum"));
			const wraps = node => {
				const box = node.closest(".lh-nobreak") ?? node;
				return box.scrollWidth<=box.clientWidth+1 && box.getBoundingClientRect().height>1.5*parseFloat(getComputedStyle(box).lineHeight);
			};
			const scroller = long.closest(".lh-nobreak") ?? long;
			scroller.scrollLeft=50;
			const moved=scroller.scrollLeft>0;
			scroller.scrollLeft=0;
			return {sum:wraps(sum), code:wraps(code), scrolled:moved};
		});
		assert.deepEqual(measures,{sum:true, code:true, scrolled:true});
		await snap("narrow-"+theme);
	}
	await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);
	await size(320,580);
	await page.waitForSelector(".cl-sections select");
	assert.equal(await page.$$eval(".cl-sections option",opts=>opts.filter(x=>!x.disabled).length),5);
	assert.ok(await page.evaluate(()=>{
		const previous=Object.getOwnPropertyDescriptor(window,"localStorage");
		// about:blank has no persisted preferences. Simulate a custom shortcut
		// for the model selector and check that lesson navigation yields.
		Object.defineProperty(window,"localStorage",{configurable:true,value:{
			getItem:key=>key==="lh:keymap" ? JSON.stringify({"open-model-picker":"f6"}) : null,
		}});
		try {
			return document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"F6",bubbles:true,cancelable:true}));
		} finally {
			if(previous)Object.defineProperty(window,"localStorage",previous);
			else delete window.localStorage;
		}
	}),"F6 overrode a custom model shortcut");
	await page.keyboard.press("F6");
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".cl-sections select")));
	await page.keyboard.press("ArrowDown");
	await wait();
	assert.ok(await page.$eval("#transcript",el=>el.scrollTop>0));
	await page.select(".cl-sections select","2");
	await wait();
	assert.ok(await page.$eval(".lh-source-passage h2:nth-of-type(2)",el=>Math.abs(el.getBoundingClientRect().top-60)<30));
	await page.keyboard.press("Tab");
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".lesson-reading-switch")));
	await page.keyboard.press("Escape");
	await snap("sections-320");
	await page.keyboard.press("F6");
	await page.keyboard.press("F6");
	for (const selector of [".katex-display",'[data-testid="md-table"] > .overflow-x-auto',".lh-nobreak,.katex"]) {
		const focused=()=>page.evaluate(s=>document.activeElement.matches(s),selector);
		for (let i=0;i<5 && !await focused();i++) await page.keyboard.press("Tab");
		assert.ok(await focused(),"Keyboard access to "+selector);
		await page.keyboard.press("ArrowRight");
		assert.ok(await page.evaluate(()=>document.activeElement.scrollLeft>0),"Could not pan "+selector);
		await page.keyboard.press("ArrowLeft");
		assert.equal(await page.evaluate(()=>document.activeElement.scrollLeft),0);
	}
	await page.keyboard.press("Escape");
	await size(1420,840);
	await page.waitForSelector(".lesson-outline button:nth-of-type(2)");
	await page.click(".lesson-outline button:nth-of-type(2)");
	await wait();
	assert.equal(await page.$eval('.lesson-outline [aria-current]', el=>el.textContent.includes("Choose the system")),true);
	const headingTop = () => page.$eval(".lh-source-passage h2", el=>el.getBoundingClientRect().top);
	const beforeSwitch = await headingTop();
	await page.click(".lesson-reading-switch");
	await page.waitForSelector(".lesson-outline", {hidden:true});
	assert.ok(await page.$eval(".lh-transcript-column", col=>col.clientWidth>1000));
	assert.ok(Math.abs(await headingTop() - beforeSwitch) < 2, "Switching widths lost the current heading");
	await page.evaluate(()=>window.listen());
	await wait();
	await page.evaluate(()=>window.say("Reading view."));
	await page.waitForSelector(".lesson-outline");
	await page.evaluate(()=>window.say("Go to section three."));
	await page.waitForFunction(()=>document.querySelector('.lesson-outline [aria-current]')?.textContent.includes("Work along one axis"));
	assert.equal(await page.$(".voice-step"), null);
	await page.evaluate(()=>window.view("quiz"));
	await size(1070,570);
	await page.waitForSelector("[data-kbdrow]");
	await wait();
	await page.evaluate(()=>window.say("Mass is 50 kilograms."));
	await wait();
	await page.evaluate(()=>window.say("Choose B."));
	await wait();
	await page.waitForSelector(".voice-pad");
	await snap("choices");
	for (const item of ["[data-kbdrow='3']","[data-kbdrow='4']","[data-question-confidence]","[data-answer-editor] button[type=submit]"]) {
		assert.ok(await page.$eval(item, el=>{
			const r=el.getBoundingClientRect();
			return r.top>=0 && r.bottom<=innerHeight && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
		}),item+" was obscured");
	}
	await page.focus('[data-kbdrow="0"]');
	await page.keyboard.press("Tab");
	assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("aria-label")), "Edit spoken lines");
	await page.keyboard.press("Enter");
	await page.waitForFunction(()=>document.activeElement.matches(".voice-source"));
	await page.evaluate(()=>window.view("long"));
	await wait();
	await page.evaluate(()=>window.say("Choose D."));
	await wait();
	assert.equal(await page.$eval('[aria-checked="true"]', el=>{
		const area=el.closest("[data-question-options]").getBoundingClientRect(), row=el.getBoundingClientRect();
		return row.top < area.bottom && row.bottom > area.top;
	}), true);
	// Simulate thinking out loud while rereading an earlier equation. Check
	// real CSS overflow and browser scroll events, including on a short screen.
	for (let i=1;i<=12;i++) {
		await page.evaluate(i=>window.say("Distance of " + i + " equals " + (i*2) + " meters."),i);
		await wait();
	}
	await page.waitForFunction(()=>document.querySelectorAll(".voice-value-list button").length >= 12);
	const atEnd = () => page.$eval(".voice-work", el=>el.scrollHeight - el.clientHeight - el.scrollTop < 3);
	assert.ok(await page.$eval(".voice-work", el=>el.scrollHeight > el.clientHeight));
	assert.ok(await atEnd(), "Notebook did not follow new equations");
	await page.$eval(".voice-work", el=>{el.scrollTop=12;});
	await wait();
	await page.evaluate(()=>window.partial("I should check the units"));
	await page.waitForSelector(".voice-partial");
	await wait();
	assert.equal(await page.$eval(".voice-work", el=>el.scrollTop),12,"Speech preview moved the notebook");
	await page.evaluate(()=>window.say("I should check the units."));
	await wait();
	assert.equal(await page.$eval(".voice-work", el=>el.scrollTop),12,"Final speech moved the notebook");
	await page.evaluate(()=>window.say("Back to work."));
	await wait();
	assert.ok(await atEnd(), "Spoken jump failed to return to the last line");
	await page.click(".voice-value-list button:first-child");
	await wait();
	assert.ok(await page.$eval(".voice-step[data-located]", el=>{
		const box=el.closest(".voice-work").getBoundingClientRect(), row=el.getBoundingClientRect();
		return row.top >= box.top - 1 && row.bottom <= box.bottom + 1;
	}),"Clicking a saved variable did not show its equation");
	const say=async line=>{await page.evaluate(line=>window.say(line),line); await wait();};
	const hit=async (...selectors)=>{
		for (const selector of selectors) {
			const failure=await page.$eval(selector, el=>{
				const r=el.getBoundingClientRect();
				const topmost=document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
				if(r.top>=0 && r.bottom<=innerHeight && r.width && r.height && el.contains(topmost)) return;
				return {rect:r.toJSON(),over:topmost?.tagName, width:innerWidth, height:innerHeight};
			});
			assert.ok(!failure,selector+" is obscured "+JSON.stringify(failure));
		}
	};
	const rowFocus=()=>page.evaluate(()=>document.activeElement.getAttribute("data-kbdrow"));
	const selected=()=>page.$eval("[data-choice-summary]",el=>el.textContent);
	const promptScroll=()=>page.evaluate(()=>document.querySelector("[data-answer-prompt]").scrollTop ||
		document.querySelector("[data-question-and-options]")?.scrollTop || 0);
	const workText=()=>page.$$eval(".voice-step",rows=>rows.map(row=>row.textContent));
	const sendButton="[data-answer-footer] button", micButton=".voice-footer button";
	const answer=async (kind,live,w,h,theme="chimpland-paper",prose=16)=>{
		await size(w,h);
		await page.evaluate(({kind,live,theme,prose})=>{
			window.theme(theme);
			document.documentElement.style.setProperty("--lh-prose-size",prose+"px");
			window.startCase(kind,live);
		},{kind,live,theme,prose});
		await wait(); await wait();
	};
	await answer("parts",false,1100,720);
	await page.click(".cl-math-open");
	await page.waitForSelector("math-field");
	await page.click("math-field");
	await page.waitForFunction(() => document.activeElement.tagName === "MATH-FIELD");
	await page.keyboard.type("b=3");
	assert.equal(await page.$('[aria-label="Vary b"]'),null);
	await page.keyboard.press("Enter");
	await page.waitForSelector('[aria-label="Equation 2"]');
	await page.waitForFunction(() => document.activeElement.getAttribute("aria-label") === "Equation 2");
	await page.keyboard.type("f(x)=b*x");
	assert.equal(await page.$(".cl-plot output"),null);
	await page.waitForSelector(".cl-calc");
	await page.click(".cl-calc");
	await page.waitForSelector(".cl-plot output");
	await page.focus(".cl-plot input");
	await page.keyboard.press("ArrowRight");
	await wait();
	assert.match(await page.$eval(".cl-plot output",el=>el.textContent), /0.3/);
	await page.focus('[aria-label="Vary b"]');
	await page.keyboard.press("Home");
	await wait();
	assert.match(await page.$eval(".cl-plot output",el=>el.textContent), /-0.6/);
	await page.click(".cl-insert button:nth-child(2)");
	await page.keyboard.type("The slope changed sign.");
	await snap("function-trace");
	const toggleAnswer = async (legacy = false) => {
		await page.keyboard.down("Control");
		if (legacy) await page.keyboard.down("Shift");
		await page.keyboard.press(legacy ? "Period" : "Slash");
		if (legacy) await page.keyboard.up("Shift");
		await page.keyboard.up("Control");
		await wait();
	};
	await page.keyboard.press("Slash");
	assert.equal(await page.evaluate(()=>document.activeElement.value), "The slope changed sign./");
	await page.keyboard.press("Backspace");
	await page.evaluate(()=>document.activeElement.setSelectionRange(4,9));
	await toggleAnswer();
	await page.waitForSelector('[data-testid="question-dock-bar"]',{visible:true,timeout:2000});
	await toggleAnswer();
	assert.deepEqual(await page.evaluate(()=>[document.activeElement.value,document.activeElement.selectionStart,document.activeElement.selectionEnd]),["The slope changed sign.",4,9]);
	await page.click("math-field");
	await page.waitForFunction(() => document.activeElement.tagName === "MATH-FIELD");
	await toggleAnswer(true);
	await toggleAnswer();
	assert.equal(await page.evaluate(()=>document.activeElement.tagName),"MATH-FIELD");
	assert.equal(await page.evaluate(()=>window.calls.sends), 0);
	await answer("practice",false,1152,720,"chimpland");
	await page.waitForSelector(".voice-native .notebook-example-line", {visible:true});
	await snap("notebook-dark");
	const editor="[data-answer-editor] [data-file-path-input]";
	await page.focus(editor);
	await page.keyboard.sendCharacter("x = 5\nx × 32");
	await wait();
	assert.equal(await page.$(".notebook-example"),null);
	assert.doesNotMatch(await page.$eval(".voice-preview",el=>el.textContent), /160/);
	await page.waitForSelector(".cl-calc");
	await page.click(".cl-calc");
	await page.focus(editor);
	assert.match(await page.$eval(".voice-preview > div:last-child [data-tex]",el=>el.dataset.tex),/= 160$/);
	await snap("notebook-example-typed");
	await toggleAnswer();
	await page.waitForSelector('[data-testid="practice-dock-bar"]',{visible:true,timeout:2000});
	await toggleAnswer();
	assert.equal(await page.$eval(editor,el=>el===document.activeElement),true);
	assert.equal(await page.evaluate(()=>window.calls.sends),0);
	await answer("parts",true,1420,890);
	await page.waitForSelector(".voice-paper .notebook-example-line", {visible:true});
	await snap("notebook-speaking");
	await page.evaluate(()=>window.partial("I think"));
	await wait();
	assert.equal(await page.$(".notebook-example"),null);
	await say("Calculator on.");
	for(const phrase of ["Part A.", "I take east to be positive and include both carts in the system.", "Part B.", "Mass of A equals 2 kilograms.", "Mass of B equals 1 kilogram.", "Initial velocity of A equals 3 meters per second.", "Initial velocity of B equals zero meters per second.", "Final velocity equals open parentheses mass of A times initial velocity of A plus mass of B times initial velocity of B close parentheses divided by open parentheses mass of A plus mass of B close parentheses.", "End equation."]) await say(phrase);
	assert.equal(await page.$$eval("[data-prompt-jump]",buttons=>buttons.map(b=>b.textContent).join("")),"ABCDE");
	assert.match(await page.$eval(".voice-step:last-child [data-tex]",el=>el.dataset.tex),/= 2\\,\\text\{m\/s\}/);
	assert.ok(await atEnd());
	await hit(sendButton,micButton,".voice-values-toggle");
	const original=await workText();
	await page.click(".voice-values-toggle");
	await wait();
	assert.ok(await page.$(".voice-value-list[hidden]"));
	await say("Show values.");
	assert.equal(await page.$(".voice-value-list[hidden]"),null);
	await snap("frq");
	await size(1048,600);
	await hit(sendButton,micButton,"[data-prompt-jump=D]");
	assert.ok(await atEnd(),"A short window lost the last calculation");
	await page.click("[data-prompt-jump=D]");
	await wait();
	assert.ok(await promptScroll()>0,"Click did not scroll the prompt");
	assert.ok(await page.$("[data-prompt-jump=D][aria-current=location]"));
	await page.$eval("[data-answer-prompt]",el=>el.scrollTop=0);
	await wait();
	assert.ok(await page.$('[aria-label="Start of question"][aria-current=location]'));
	await page.click("[data-prompt-jump=D]");
	await say("Go to the top of the question.");
	assert.equal(await promptScroll(),0);
	await say("Scroll the question down.");
	assert.ok(await promptScroll()>0);
	await say("Show question part D.");
	assert.ok(await promptScroll()>0);
	await page.evaluate(()=>document.activeElement.blur());
	await snap("frq-short");
	await size(410,700);
	await wait(); await wait();
	assert.ok(await promptScroll()>0,"Switching to stacked lost the reader's place");
	assert.ok(await atEnd(),"Switching to stacked lost the last calculation");
	await hit(sendButton,micButton,".voice-tools .study-shortcut","[data-prompt-jump=C]");
	await say("Show question part C.");
	await say("Back to work.");
	assert.ok(await atEnd(),"Final substitution was clipped after Back to work");
	assert.deepEqual(await workText(),original,"Navigation changed the answer");
	await snap("frq-stacked");
	await answer("pick",false,1152,720);
	await page.waitForSelector(".voice-native .notebook-example-line", {visible:true});
	assert.ok(await page.$eval(".notebook-example-line", line=>{
		const edit = document.querySelector("[data-answer-editor] [data-file-path-input]");
		const box = line.lastElementChild.getBoundingClientRect();
		return edit.textContent==="" && edit.getAttribute("aria-describedby")===line.parentElement.id &&
			document.elementFromPoint(box.left+1,box.top+1)===edit;
	}),"Blank-page math should leave the editable paper clickable");
	await hit(".voice-start-answer","[data-kbdrow='3']","[data-testid=confidence-slider]");
	await snap("short-quiz");
	await page.click(".voice-start-answer");
	await page.waitForSelector(".voice-pad");
	await say("Choose B.");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Space");
	assert.match(await selected(),/Selected C/);
	await answer("reason",true,1080,610,"chimpland",22);
	await say("Choose B with 85 percent confidence.");
	assert.match(await page.$eval("[data-prompt-title]",el=>el.textContent),/4 choices/);
	assert.ok(await page.$eval("[data-answer-prompt]",el=>el.querySelector("[data-prompt-text]").getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1),"Long choices hid the end of the question");
	assert.equal(await page.$eval("[data-testid=confidence-slider]",el=>el.value),"85");
	assert.equal(await selected(),"Selected B · 85%");
	await hit(sendButton,micButton,"[data-kbdrow='1']","[data-testid=confidence-slider]");
	await snap("zoom-quiz");
	const promptWidth = () => page.$eval("[data-answer-prompt]",el=>el.clientWidth);
	const originalWidth = await promptWidth();
	await page.focus(".cl-widen");
	await page.keyboard.press("Enter");
	await wait();
	assert.ok(await promptWidth() > originalWidth);
	assert.equal(await selected(),"Selected B · 85%");
	await hit(".cl-widen",sendButton,micButton,"[data-testid=confidence-slider]");
	await snap("wide-choices");
	await page.keyboard.press("Space");
	await wait();
	assert.equal(await promptWidth(),originalWidth);
	assert.equal(await selected(),"Selected B · 85%");
	await page.keyboard.press("ArrowDown");
	await page.click("[data-kbdrow='2']");
	await page.keyboard.press("Space");
	await wait();
	assert.equal(await rowFocus(),"2");
	assert.equal(await selected(),"Selected C · 85%");
	assert.equal(await page.$eval('[aria-checked="true"]',el=>el.dataset.kbdrow),"2");
	assert.doesNotMatch(await page.$eval(".voice-field",el=>el.textContent),/Selected B/);
	await page.keyboard.press("ArrowDown");
	assert.equal(await rowFocus(),"3");
	await say("I don't know.");
	await say("Confidence ninety percent.");
	assert.equal(await page.$eval("[data-testid=confidence-slider]",el=>el.disabled),true);
	await say("Choose A.");
	assert.equal(await selected(),"Selected A · 85%");
	await say("Choose C with ninety percent confidence.");
	assert.equal(await selected(),"Selected C · 90%");
	// Simulate a very short browser split. The prompt was previously
	// squeezed to just its title, with no readable question beneath.
	await size(1100,375);
	await say("Go to the top of the question.");
	assert.ok(await page.$eval("[data-answer-prompt]",el=>el.clientHeight>=145));
	await snap("short-height-quiz");
	await say("Choose A.");
	await hit("[data-kbdrow='0']");
	await say("Confidence seventy percent.");
	await hit("[data-testid=confidence-slider]");
	await answer("integrated",false,1360,855);
	await page.click('[data-kbdrow="1"]');
	await page.focus("[data-answer-editor] [data-file-path-input]");
	await page.keyboard.type("The final value is smaller.");
	await snap("lesson-with-check");
	// While reading an overflowing term, arrows must not change a quiz
	// choice or its confidence. Escape returns to the draft and its caret.
	await answer("indivisible",false,1130,735);
	await page.click('[data-kbdrow="1"]');
	await page.focus(editor);
	await page.keyboard.type("East West");
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("F6");
	await page.keyboard.press("F6");
	const wideMath=()=>page.evaluate(()=>document.activeElement.matches(".lh-nobreak,.katex") &&
		document.activeElement.closest("[data-answer-prompt]")!==null);
	for(let i=0;i<4&&!await wideMath();i++)await page.keyboard.press("Tab");
	assert.ok(await wideMath());
	await page.keyboard.press("ArrowRight");
	assert.ok(await page.evaluate(()=>document.activeElement.scrollLeft>0));
	assert.equal(await selected(),"Selected B · 50%");
	await page.keyboard.press("Escape");
	await page.keyboard.type("!");
	assert.equal(await page.$eval(editor,el=>el.textContent),"East Wes!t");
	await answer("multi",false,1220,705);
	await page.waitForSelector('[data-kbdrow][role=checkbox]');
	await page.focus('[data-kbdrow="0"]');
	await page.keyboard.press("Space");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Space");
	await wait();
	assert.equal(await selected(),"Selected A, C · 50%");
	assert.equal(await page.$$eval('[role="checkbox"][aria-checked=true]',els=>els.length),2);
	await page.keyboard.press("Tab");
	assert.ok(await page.evaluate(()=>document.activeElement.matches("[data-file-path-input]")));
	await page.keyboard.type("I am checking both directions.");
	await snap("multiple-choice");
	await page.click(".voice-start-answer");
	await say("Choose B and D.");
	// A spoken selection adds to the existing set. Removal is explicit.
	assert.equal(await selected(),"Selected A, B, C, D · 50%");
	await say("Remove A and C.");
	assert.equal(await selected(),"Selected B, D · 50%");
	await snap("multiple-choice-spoken");
	await answer("motion",true,1230,710,"chimpland");
	await say("Initial velocity is five meters per second.");
	await say("Final velocity is twenty-five meters per second.");
	await say("Time is four seconds.");
	assert.equal(await page.$(".voice-origin button"), null);
	await say("Calculator on.");
	await hit(sendButton,micButton,".voice-origin button",".voice-step:first-child [data-tex]");
	assert.match(await page.$eval(".voice-origin",el=>el.textContent),/Inferred.*preview only/);
	assert.match(await page.$eval(".voice-step:last-child [data-tex]",el=>el.dataset.tex),/= 5\\,\\text\{m\/s\}\^2/);
	await snap("motion-inferred");
	await page.click(".voice-origin button");
	await wait();
	assert.match(await page.$eval(".voice-origin",el=>el.textContent),/Calculated/);
	await say("Undo.");
	await say("Include calculation.");
	assert.doesNotMatch((await workText()).join(" "),/Inferred/);
	await say("Change time to two.");
	assert.match(await page.$eval(".voice-step:last-child [data-tex]",el=>el.dataset.tex),/= 10\\,\\text\{m\/s\}\^2/);
	await snap("motion-calculated");
	const savedWork = await workText();
	await page.click(".voice-graph-link");
	await page.waitForSelector(".study-motion");
	await page.click(".study-motion .study-row button:nth-child(2)");
	await page.click('[aria-label="Double acceleration"]');
	await wait();
	assert.match(await page.$eval(".motion-reading",node=>node.textContent),/25 m\/s/);
	assert.match(await page.$eval(".motion-reading + .motion-reading",node=>node.textContent),/45 m\/s/);
	await page.$eval(".study-body",el=>el.scrollTop=0);
	await wait();
	await snap("motion-from-notebook");
	await page.keyboard.press("Escape");
	await wait();
	assert.equal(await page.$(".study-motion"),null);
	assert.deepEqual(await workText(),savedWork);
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".voice-graph-link")));
	await answer("practice",true,1230,640,"chimpland");
	await say("Time is four seconds.");
	await say("Calculator on.");
	await say("5 meters plus 2 seconds.");
	await hit(sendButton,micButton,".voice-check");
	await snap("practice");
	await page.click('[aria-label="Type a voice command"]');
	await page.keyboard.type("5 x 32");
	await page.keyboard.press("Enter");
	await wait();
	assert.match(await page.$eval(".voice-step:last-child [data-tex]",el=>el.dataset.tex),/= 160/);
	await page.click('[aria-label="Type a voice command"]');
	await page.click('[aria-label="Edit spoken lines"]');
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".voice-source")));
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	await page.keyboard.type("8 x 7");
	await wait();
	assert.match(await page.$eval(".voice-preview",el=>el.textContent),/56/);
	await page.click('[aria-label="Edit spoken lines"]');
	await page.click(".voice-clear");
	await wait();
	assert.equal((await workText()).length,0);
	await page.click('[aria-label="Undo"]');
	await wait();
	assert.match((await workText()).join(" "),/56/);

	const micStarts=await page.evaluate(()=>window.calls.starts);
	await answer("motion",false,1380,810);
	await page.focus(editor);
	await page.keyboard.sendCharacter("Initial velocity is five meters per second.\nFinal velocity is twenty-five meters per second.\nTime is four seconds.");
	await wait();
	assert.equal(await page.$(".voice-native .voice-graph-link"), null);
	await page.click(".voice-native .cl-calc");
	await wait();
	await hit(".voice-native .voice-graph-link");
	const typedMotion=await page.$eval(editor,el=>el.innerText);
	await snap("typed-motion");
	await page.click(".voice-native .voice-graph-link");
	await page.waitForSelector(".study-motion");
	await page.keyboard.press("Escape");
	await wait();
	assert.equal(await page.$eval(editor,el=>el.innerText),typedMotion);
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".voice-native .voice-graph-link")));
	assert.equal(await page.evaluate(()=>window.calls.starts),micStarts);

	await answer("parts",true,1090,570,"chimpland-paper",18);
	for(let i=1;i<=21;i++) await say("Distance of " + i + " equals " + i + " meters.");
	await hit(sendButton,micButton);
	// The same list becomes a horizontal strip in a compact notebook.
	// Move it and type in the same frame, before a scroll event is delivered.
	for(const [width,height,axis] of [[1450,850,"scrollTop"],[1090,570,"scrollLeft"]]){
		await size(width,height);
		await page.click('[aria-label="Type a voice command"]');
		await wait();
		const position=await page.$eval(".voice-value-list",(el,axis)=>{
			el[axis]=127;
			document.querySelector(".voice-keyboard input").select();
			document.execCommand("insertText",false,"I");
			return el[axis];
		},axis);
		assert.ok(position>0,"Expected a scrollable values list on "+axis);
		await page.keyboard.type(" will compare the directions.");
		await page.evaluate(()=>window.partial("The carts are moving."));
		await wait();
		assert.equal(await page.$eval(".voice-value-list",(el,axis)=>el[axis],axis),position,"Values moved on "+axis);
		await snap("values-"+axis);
		await page.evaluate(()=>window.partial(""));
		await page.click('[aria-label="Type a voice command"]');
	}
	await say("Show line one.");
	await say("Scroll notebook to the bottom.");
	await page.evaluate(()=>window.partial("I should check the units."));
	await wait();
	assert.ok(await atEnd(),"An old jump pulled the paper away from a new partial");
	await page.evaluate(()=>window.partial(""));
	await page.evaluate(()=>{
		document.documentElement.style.fontSize="18px";
		document.documentElement.style.setProperty("--lh-prose-size","22px");
	});
	await size(620,570);
	await wait(); await wait();
	assert.ok(await atEnd(),"Text zoom lost the latest line");
	await say("Show question part B.");
	await hit("[data-prompt-jump=B]");
	assert.ok(await page.$("[data-prompt-jump=B][aria-current=location]"));
	await snap("zoom-frq");
	await say("Go to line eleven.");
	await hit('[aria-label="Edit line 11"]');
	await say("Back to work.");
	await hit('[aria-label="Edit line 21"]',micButton,sendButton);
	await say("Show line nineteen.");
	await page.click('[aria-label="Edit line 19"]');
	await wait();
	assert.equal(await page.$eval(".voice-source",el=>el.value.substring(el.selectionStart,el.selectionEnd)),"Distance of 19 equals 19 meters.");
	assert.ok(await page.$eval(".voice-source",el=>el.scrollTop>0),"Selected source is still offscreen");
	await snap("edit-late-line");
	await page.keyboard.type("Distance of 19 equals 23 meters.");
	await wait();
	await page.click('[aria-label="Edit spoken lines"]');
	await say("Go to line nineteen.");
	await hit('[aria-label="Edit line 19"]');
	assert.match(await page.$eval('.voice-step[data-line="18"] [data-tex]',el=>el.dataset.tex),/23/);
	await snap("corrected-line");
	await page.evaluate(()=>{ document.documentElement.style.fontSize=""; });
	for (const kind of ["practice", "parts", "reason"]) {
		await answer(kind,false,1100,600,"chimpland-paper",22);
		await snap("notebook-"+kind+"-zoom");
		const input="[data-answer-editor] [data-file-path-input]";
		await page.focus(input);
		await page.keyboard.sendCharacter(Array.from({length:18},(_,n)=>"Distance of "+(n+1)+" equals "+(n+2)+" meters.").join("\n"));
		await wait();
		await hit(input,".voice-native .voice-preview",".voice-native-actions button",".voice-start-answer");
		assert.equal(await page.$(".notebook-example"), null);
		assert.ok(await page.$eval(input,el=>{
			const box=el.getBoundingClientRect(), caret=document.getSelection().getRangeAt(0).getBoundingClientRect();
			return caret.top>=box.top-1 && caret.bottom<=box.bottom+1;
		}),kind+" caret hidden after a long paste");
		await snap("typed-"+kind);
		if (kind === "reason") {
			// Reproduce a trackpad scroll and the first keystroke of a thought
			// in the same paint. The browser has not delivered "scroll" yet.
			const first = await page.$eval(".voice-native .voice-preview", el=>{
				el.scrollTop = el.children[5].offsetTop - el.firstElementChild.offsetTop;
				const reading = el.scrollTop;
				document.execCommand("insertText", false, " I");
				return reading;
			});
			await wait();
			assert.ok(first > 0);
			const position=()=>page.$eval(".voice-native .voice-preview",el=>el.scrollTop);
			assert.equal(await position(),first,"The first keystroke moved the chosen equation");
			await page.keyboard.type(" still need the direction.");
			await wait();
			assert.equal(await position(),first,"Typing reasoning moved the chosen equation");
			await snap("reasoning-at-equation");
			const chosen = '.voice-preview [data-line="5"] .voice-bookmark';
			const formula = await page.$eval(".voice-preview [data-line='5'] [data-tex]",n=>n.dataset.tex);
			await page.click(chosen);
			await wait();
			assert.ok(await page.evaluate(()=>document.activeElement.matches("[data-file-path-input]")));
			await page.keyboard.type(" East is positive.");
			await wait();
			assert.equal(await page.$eval(".voice-preview[data-held] > :not([hidden]) [data-tex]",n=>n.dataset.tex),formula);
			await snap("equation-kept");
			await page.focus(chosen);
			await page.keyboard.press("Enter");
			await wait();
			assert.equal(await page.$(".voice-preview[data-held]"),null);
			await hit(chosen);
			assert.match(await page.$eval(input,n=>n.textContent),/East is positive/);
			await page.focus(input);
			await page.keyboard.press("F6");
			assert.ok(await page.evaluate(()=>document.activeElement.matches(".lesson-reading-switch")));
			await page.keyboard.press("F6");
			assert.ok(await page.evaluate(()=>document.activeElement.matches(".cl-widen")));
			await page.keyboard.press("F6");
			assert.ok(await page.evaluate(()=>document.activeElement.matches(".cl-math-open")));
			await page.keyboard.press("Tab");
			assert.ok(await page.evaluate(()=>document.activeElement.matches(".voice-start-answer")));
			await page.keyboard.press("Escape");
			assert.ok(await page.evaluate(()=>document.activeElement.matches("[data-file-path-input]")));
		}
		await page.click(".voice-native-actions button:last-child");
		await wait();
		await page.click(".voice-native-actions button");
		await wait();
		assert.match(await page.$eval("[data-answer-footer]",el=>el.textContent),/↵ submits/);
		await page.click(".voice-start-answer");
		await wait();
		assert.match(await page.$eval("[data-answer-footer]",el=>el.textContent),/↵ submits/);
	}
	// On a short page visiting the question can scroll the writer away.
	// Escape should restore the insertion point and make it visible again.
	await page.evaluate(()=>document.documentElement.style.fontSize="24px");
	await answer("parts",false,320,420,"chimpland",21);
	await page.focus(editor);
	await page.keyboard.type("East is positive.");
	await page.keyboard.press("F6");
	await page.keyboard.press("F6");
	assert.ok(await page.evaluate(()=>!!document.activeElement.closest("[data-prompt-title]")));
	await page.keyboard.press("Escape");
	await wait();
	await snap("keyboard-return");
	await hit(".voice-start-answer");
	assert.ok(await page.$eval("[data-answer-editor] .uppercase",label=>{
		const text=document.createRange();
		text.selectNodeContents(label);
		const rect=text.getBoundingClientRect();
		return rect.height < 1.6*parseFloat(getComputedStyle(label).fontSize) &&
			rect.right < label.parentElement.querySelector(".voice-start-answer").getBoundingClientRect().left;
	}),"Notebook label wrapped or collided with Dictate");
	assert.ok(await page.evaluate(()=>{
		const field=document.activeElement;
		const caret=document.getSelection().getRangeAt(0).getBoundingClientRect();
		return field.matches("[data-file-path-input]") && field.contains(document.elementFromPoint(caret.x,caret.top+caret.height/2));
	}),"Returning from the question hid the caret");
	for (const [w,h,zoom] of [[320,568,24],[640,360,32],[1100,320,16]]) {
		await page.evaluate(px=>document.documentElement.style.fontSize=px+"px",zoom);
		await answer("parts",true,w,h,"chimpland-paper",22);
		await page.waitForSelector("[data-prompt-jump=B]");
		await say("Scroll the question to the top.");
		await say("Scroll the question down.");
		await snap("scroll-heading-"+w);
		assert.ok(await page.evaluate(()=>{
			const prompt=document.querySelector("[data-answer-prompt]");
			const dock=prompt.closest("[data-dock-viewport]");
			const page=[prompt,prompt.closest("[data-dock-scroll-area]"),dock].find(el=>el && el.scrollHeight>el.clientHeight && el.clientHeight);
			const title=prompt.querySelector("[data-prompt-title]");
			const end=Math.min(dock.getBoundingClientRect().bottom,page.getBoundingClientRect().bottom);
			return page.scrollTop>0 && page.scrollTop<=end-title.getBoundingClientRect().bottom;
		}),"speech must not skip a line beneath the sticky heading at "+w);
		assert.ok(await page.$eval("[data-prompt-title]",title=>{
			const dock=title.closest("[data-dock-viewport]");
			const prompt=title.closest("[data-answer-prompt]");
			// The stacked prompt is display:contents. Its parent owns the scrollport.
			const clip=prompt.clientHeight ? prompt : prompt.closest("[data-question-and-options]");
			const bottom=Math.min(dock.getBoundingClientRect().bottom,clip.getBoundingClientRect().bottom);
			const line=parseFloat(getComputedStyle(prompt.querySelector("[data-prompt-text] p")).lineHeight);
			return bottom-title.getBoundingClientRect().bottom>=2*line;
		}),"Part selector leaves fewer than two readable lines at "+w);
		await say("Scroll the question to the bottom.");
		await say("Scroll the question down.");
		assert.ok(await page.$eval("[data-prompt-text] p:last-child",el=>el.getBoundingClientRect().bottom<=
			el.closest("[data-dock-viewport]").getBoundingClientRect().bottom+1),"final instruction hidden at "+w);
	}
	for(const [width,zoom] of [[320,28],[320,32],[375,32]]) {
		await page.evaluate(px=>document.documentElement.style.fontSize=px+"px",zoom);
		await answer("reason",true,width,610,"chimpland",22);
		await say("Choose C with 90 percent confidence.");
		const rail='[data-testid="confidence-slider"]';
		await page.$eval(rail,node=>node.scrollIntoView({block:"center"}));
		await wait();
		assert.ok(await page.$eval(rail,node=>{
			const r=node.getBoundingClientRect();
			return r.width>=110 && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===node;
		}),"confidence rail collapsed at "+width);
		await page.focus(rail);
		await page.keyboard.press("ArrowRight");
		await wait();
		assert.ok(await page.$eval(rail,n=>Number(n.value)>90));
		await page.$eval("[data-answer-footer]",el=>el.scrollIntoView({block:"end"}));
		await wait();
		assert.ok(await page.$eval("[data-choice-summary]",node=>{
			const button=node.closest("[data-answer-footer]").querySelector("button").getBoundingClientRect();
			const text=document.createRange();
			text.selectNodeContents(node);
			return !!node.textContent && [...text.getClientRects()].every(r=>r.right<=button.left || r.bottom<=button.top);
		}),"choice summary overlaps Submit at "+width);
		await snap("confidence-"+width+"-"+zoom);
	}
	await size(1320,800);
	await page.evaluate(()=>{
		document.documentElement.style.fontSize="";
		document.documentElement.style.setProperty("--lh-prose-size","18px");
		window.theme("chimpland-paper");
		window.view("side");
	});
	await page.waitForSelector("[data-testid=side-conversation-button]");
	const sideEntry="[data-testid=side-conversation-button]", sideWriter="[data-testid=side-thread-input]";
	await page.click(sideEntry);
	await page.waitForFunction(()=>document.activeElement.matches("[data-testid=side-thread-input]"));
	await page.keyboard.type("Does that also hold in a rebound?");
	await page.keyboard.press("Tab");
	assert.ok(await page.evaluate(()=>document.activeElement.matches("[data-testid=side-dictation-toggle]")));
	await snap("side-question");
	await page.click('[aria-label="Dock side conversation"]');
	await page.waitForSelector("[data-testid=side-thread-panel]");
	await hit(sideWriter);
	assert.match(await page.$eval(sideWriter,el=>el.value),/rebound/);
	await page.evaluate(()=>window.theme("chimpland"));
	await snap("side-docked");
	await page.click('[aria-label="Float side conversation"]');
	await page.waitForSelector("[data-testid=side-thread-popover]");
	await size(320,590);
	await page.evaluate(()=>document.documentElement.style.fontSize="20px");
	await wait(); await wait();
	await snap("side-narrow");
	await hit(sideWriter,"[data-testid=side-dictation-toggle]",'[aria-label="Send side question"]');
	assert.match(await page.$eval(sideWriter,el=>el.value),/rebound/);
	await page.focus(sideWriter);
	await page.keyboard.press("Escape");
	await wait();
	assert.equal(await page.$("[data-testid=side-thread]"),null);
	await page.evaluate(()=>document.documentElement.style.setProperty("--lh-prose-size","22px"));
	for (const [w,h,theme] of [[375,700,"chimpland-paper"],[1440,900,"chimpland"]]) {
		await page.evaluate(id=>{document.documentElement.style.fontSize="";window.theme(id);window.view("miss");},theme);
		await size(w,h);
		const disclosure="[data-missed-check] button";
		await page.waitForSelector("[data-missed-check] .katex");
		await page.$eval(disclosure,button=>button.scrollIntoView({block:"end"}));
		assert.match(await page.$eval("[data-testid=answered-card]",card=>card.textContent),/It still moves east/);
		// Measure the settled ink over the actual card. A button's transient
		// hover or theme transition is not a reliable color reference.
		const contrast=await page.$eval("[data-testid=your-thinking] .lh-prose",async el=>{
			const root=el.closest("[data-testid=your-thinking]");
			await Promise.allSettled(root.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition).map(a=>a.finished));
			const ctx=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
			const paint=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);};
			const luminance=()=>{
				const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,c=>{
					const v=c/255;
					return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
				});
				return .2126*r+.7152*g+.0722*b;
			};
			const layers=[];
			for(let node=el;node;node=node.parentElement) layers.push(getComputedStyle(node).backgroundColor);
			layers.reverse().forEach(paint);
			const paper=luminance();
			paint(getComputedStyle(el).color);
			const ink=luminance();
			return (Math.max(paper,ink)+.05)/(Math.min(paper,ink)+.05);
		});
		console.log(theme+" learner reasoning contrast "+contrast.toFixed(2));
		assert.ok(contrast>=4.5,"Learner reasoning is too faint in "+theme);
		await snap("teaching-after-miss-"+w);
		await page.focus(disclosure);
		await page.keyboard.press("Enter");
		await wait();
		assert.equal(await page.$("[data-missed-check] .katex"),null);
		await page.keyboard.press("Space");
		await page.waitForSelector("[data-missed-check] .katex");
	}
	assert.deepEqual(errors,[]);
	assert.equal(await page.evaluate(()=>window.calls.sends+window.calls.requests), 0);
	console.log("Passed worked visuals, unaided checks, delayed demos, home, lesson navigation, keyboard and voice, choices and confidence, five-part FRQ, practice, zoom, graphs, side questions, notebook edits and scroll checks.");
} finally {
	await browser?.close();
	rmSync(home,{recursive:true,force:true});
}

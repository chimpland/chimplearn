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
	compiled.css, read("app/voice.css"), read("components/study/study.css"), read("app/chimpland.css"), read("app/lesson.css"), read("app/answer.css"),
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
		import {StudyContext} from "./components/study/context";
		import {LessonOutline, ReadingSwitch, useLessonReader} from "./components/lesson-reader";
		import {MessageResponse} from "./components/ai-elements/message";
		import {QuestionDock} from "./components/question-dock";
		import {AnsweredCard} from "./components/answered-card";
		import {MeasuredAnswer} from "./scripts/answer-workspace-fixture.jsx";
		let editor;
		window.calls = {starts:0, sends:0, requests:0, opened:""};
		let first = true;
		window.lhVoice = {tutorial:async action => {
			if (action === "pending") return first;
			if (action === "seen") first = false;
			return true;
		}};
		window.theme = id => {
			const theme = resolveTheme(id);
			const html = document.documentElement;
			html.className = theme.mode;
			html.dataset.lhTheme = id;
			for (const [key, value] of Object.entries(themeVars(theme.colors,theme.mode))) html.style.setProperty(key, value);
		};
		window.fetch = async (path, opts) => {
			if (path !== "/api/chats" || opts?.method === "POST") { window.calls.requests++; throw Error("Unexpected request"); }
			return Response.json({chats:["Force and motion","Conservation of momentum in two dimensions",
				"A very long lesson title about free fall, acceleration and the difference between average and instantaneous velocity"]
				.map((title, i)=>({title, id:"id-"+i, updatedAt:"2026-09-0"+(4-i)+"T16:00:00Z"}))});
		};
		window.say = line => editor.final(line);
		window.partial = line => editor.partial(line);
		const lesson = [
			"# Following momentum through a collision",
			"Two carts bump into one another. During the collision, the first cart slows, and the second cart speeds up. Where did the first cart’s momentum go?",
			"## Choose the system",
			"Treat both carts as one system. The push from one cart on the other is internal. Each cart’s momentum can change even as the total stays fixed.",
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
			"Check your units in code with \x60momentum_x = sum(mass_kg[j] * velocity_x_mps[j] for j in range(10))\x60.",
		].join("\n\n");
		const room = { view:null, open:()=>{}, route:()=>false, caption:()=>false, register:()=>()=>{} };
		function Fixture() {
			const [view, change] = useState("home");
			const [active, set] = useState(false);
			const [value, write] = useState("");
			const [viewport, setViewport] = useState(null);
			const context = useRef(null);
			context.current = {scrollRef:{current:viewport}, stopScroll(){}};
			const reader = useLessonReader("lesson", null, viewport, context);
			window.view = change;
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
			return <StudyContext.Provider value={room}>
				<VoiceSession recorder={mic} targetKey={view} chatId={view} navigateLesson={view==="read" ? reader.navigate : undefined}>
					{view.startsWith("case-") ? <MeasuredAnswer key={view} kind={view.slice(5)} submit={submit}/>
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
							composerControls={<div data-testid="stats-bar" className="flex items-center justify-between px-3 pt-2 text-xs text-muted-foreground">
								<div data-testid="home-mode-switch"><button className="bg-accent">Teach</button><button>Practice</button></div>Model</div>}>
							<form data-attachment-composer="" className="flex items-end gap-1.5 rounded-2xl border bg-card p-1.5">
								<input className="lh-input min-w-0 flex-1 px-2.5 py-2" placeholder="What do you want to learn?"/>
								<button className="size-10 rounded-md bg-primary text-primary-foreground" disabled>↵</button>
							</form>
						</VoiceField>
					</div></div> : view==="read" ? <main data-session-surface="" data-reading-view={reader.reading || undefined}>
						<header className="flex items-center justify-between border-b border-border px-3" style={{height:60}}>
							<strong data-plugin-chrome-title="" className="font-title">Momentum</strong><ReadingSwitch {...reader}/>
						</header>
						<div className="relative" style={{height:"calc(100dvh - 60px)"}}>
							<div ref={setViewport} className="h-full overflow-y-auto" id="transcript">
								<div className="lh-transcript-column mx-auto w-full px-6 pt-4">
									<div className="lh-source-passage"><MessageResponse>{lesson}</MessageResponse></div>
									<div style={{height:"80vh"}}/>
								</div>
							</div>
							{reader.reading && <LessonOutline viewport={viewport} context={context} bottom={20}/>}
							<div style={{position:"absolute",bottom:0,left:0}}><VoiceField kind="message" value={value} onChange={write} onSubmit={submit}><span/></VoiceField></div>
						</div>
					</main> : <main data-answer-workspace="" style={{margin:"1rem","--dock-max-h":"calc(100dvh - 10rem)"}}>
						<QuestionDock key={view} toolName="quiz" input={question} toolCallId="quiz" expanded onExpand={()=>{}} onSubmit={submit}/>
					</main>}
				</VoiceSession>
			</StudyContext.Provider>;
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
	page.on("pageerror", e => {errors.push(e.message); console.error(e.stack);});
	await page.setContent("<!doctype html><html><head><style>" + styles + "</style></head><body><div id='fixture'></div></body></html>");
	await page.evaluate(() => {window.process={env:{NODE_ENV:"production"}};});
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
	await page.waitForSelector('[role="dialog"][aria-label="Sample lesson"] .sample-pointer');
	await page.evaluate(()=>{
		document.documentElement.classList.add("lh-electron");
		document.documentElement.dataset.lhPlatform = "darwin";
	});
	for (const [w,h,font,theme] of [[1280,850,16,"chimpland-paper"],[1440,900,16,"chimpland"],[640,650,20,"chimpland-paper"],[375,720,16,"chimpland"],[320,568,24,"chimpland-paper"]]) {
		await page.evaluate(({theme,font})=>{
			window.theme(theme);
			document.documentElement.classList.add("lh-electron");
			document.documentElement.style.fontSize=font+"px";
			document.querySelector(".sample-scroll").scrollTop=0;
		},{theme,font});
		await size(w,h);
		const problems=await page.evaluate(()=>{
			const margin=document.querySelector(".sample-scroll");
			const close=document.querySelector(".sample-close").getBoundingClientRect();
			const issues=[];
			if (margin.scrollWidth > margin.clientWidth+1) issues.push("width "+margin.scrollWidth+" vs "+margin.clientWidth);
			if (close.right>innerWidth||close.left<92||close.height>fontSize()*2.5) issues.push("covered or wrapped close button");
			function fontSize(){return parseFloat(getComputedStyle(document.documentElement).fontSize);}
			for(const el of document.querySelectorAll(".sample-pointer, .sample-paper, .sample-activities li, .sample-paper .voice-equation")){
				const r=el.getBoundingClientRect();
				if (r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+2) issues.push(el.className+" "+el.textContent.slice(0,32));
			}
			if (!document.fonts.check('26px "Reenie Beanie"')) issues.push("missing handwriting");
			return issues;
		});
		await snap("sample-"+theme+"-"+w);
		assert.deepEqual(problems,[],w+"px "+problems.join(", "));
		if(w>1000) {
			for(const [i,name] of ["Notebook","Practice","Study"].entries()){
				await page.click(".sample-top nav button:nth-child("+(i+2)+")");
				await wait();
				assert.equal(await page.evaluate(()=>document.activeElement.hasAttribute("data-sample-stop")),true);
				await snap("sample-"+name+"-"+theme);
			}
		}
	}
	await page.keyboard.press("Escape");
	await page.waitForSelector(".sample-lesson",{hidden:true});
	await page.evaluate(()=>{
		document.documentElement.style.fontSize="";
		delete document.documentElement.dataset.lhPlatform;
	});
	await size(1024,768);
	await page.focus('.voice-source-picker [aria-haspopup="dialog"]');
	await page.keyboard.press("Enter");
	await page.waitForSelector(".sample-finish");
	await page.click(".sample-finish");
	await page.waitForSelector(".sample-lesson",{hidden:true});
	await wait();
	assert.equal(await page.evaluate(()=>document.activeElement.matches('.voice-source-picker [aria-haspopup="dialog"]')),true);
	assert.equal(await page.$(".sample-pointer"),null);
	assert.equal(await page.evaluate(()=>window.calls.sends+window.calls.requests+window.calls.starts),0);
	console.log("Sample lesson: first launch, jumps, Escape, replay, focus, no recording or submissions, dark, light and zoom passed.");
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
	await size(320,568);
	await page.evaluate(()=>document.documentElement.style.fontSize="24px");
	await page.click(".voice-source-picker button:not([aria-haspopup])");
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
		await size(430,710);
		await page.waitForSelector(".lesson-outline", {hidden:true});
		assert.equal(await page.$eval("#transcript", el=>el.scrollWidth<=el.clientWidth+1),true);
		for (const span of [".lh-source-passage .katex", '.lh-source-passage [data-streamdown="inline-code"]']) {
			assert.ok(await page.$$eval(span, nodes=>nodes.some(node=>{
				const scroller=node.closest(".lh-nobreak") ?? node;
				if (scroller.scrollWidth<=scroller.clientWidth || getComputedStyle(scroller).whiteSpace!=="nowrap") return false;
				scroller.scrollLeft=50;
				const moved=scroller.scrollLeft>0;
				scroller.scrollLeft=0;
				return moved;
			})), span+" should scroll inside a narrow lesson");
		}
		await snap("narrow-"+theme);
	}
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
	await answer("practice",false,1152,720,"chimpland");
	await page.waitForSelector(".voice-native .notebook-example-line", {visible:true});
	await snap("notebook-dark");
	const editor="[data-answer-editor] [data-file-path-input]";
	await page.focus(editor);
	await page.keyboard.sendCharacter("x = 5\nx × 32");
	await wait();
	assert.equal(await page.$(".notebook-example"),null);
	assert.match(await page.$eval(".voice-preview > div:last-child [data-tex]",el=>el.dataset.tex),/= 160$/);
	await snap("notebook-example-typed");
	await answer("parts",true,1420,890);
	await page.waitForSelector(".voice-paper .notebook-example-line", {visible:true});
	await snap("notebook-speaking");
	await page.evaluate(()=>window.partial("I think"));
	await wait();
	assert.equal(await page.$(".notebook-example"),null);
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
	await answer("motion",true,1230,710,"chimpland");
	await say("Initial velocity is five meters per second.");
	await say("Final velocity is twenty-five meters per second.");
	await say("Time is four seconds.");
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
	await answer("practice",true,1230,640,"chimpland");
	await say("Time is four seconds.");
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

	await answer("parts",true,1090,570,"chimpland-paper",18);
	for(let i=1;i<=21;i++) await say("Distance of " + i + " equals " + i + " meters.");
	await hit(sendButton,micButton);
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
		await page.click(".voice-native-actions button");
		await wait();
		await page.click(".voice-native-actions button");
		await wait();
		assert.match(await page.$eval("[data-answer-footer]",el=>el.textContent),/↵ submits/);
		await page.click(".voice-start-answer");
		await wait();
		assert.match(await page.$eval("[data-answer-footer]",el=>el.textContent),/↵ submits/);
	}
	for (const [w,h,zoom] of [[320,568,24],[640,360,32],[1100,320,16]]) {
		await page.evaluate(px=>document.documentElement.style.fontSize=px+"px",zoom);
		await answer("parts",true,w,h,"chimpland-paper",22);
		await page.waitForSelector("[data-prompt-jump=B]");
		await say("Scroll the question to the top.");
		await say("Scroll the question down.");
		assert.ok(await page.evaluate(()=>{
			const prompt=document.querySelector("[data-answer-prompt]");
			const dock=prompt.closest("[data-dock-viewport]");
			const page=[prompt,prompt.closest("[data-dock-scroll-area]"),dock].find(el=>el && el.scrollHeight>el.clientHeight && el.clientHeight);
			const title=prompt.querySelector("[data-prompt-title]");
			const end=Math.min(dock.getBoundingClientRect().bottom,page.getBoundingClientRect().bottom);
			return page.scrollTop>0 && page.scrollTop<=end-title.getBoundingClientRect().bottom;
		}),"speech must not skip a line beneath the sticky heading at "+w);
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
	console.log("Passed home, lesson navigation, mic isolation, spoken choices and confidence, five-part FRQ, keyboard, practice, zoom, 21-line notebook, edits and scroll checks.");
} finally {
	await browser?.close();
	rmSync(home,{recursive:true,force:true});
}

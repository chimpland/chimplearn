// Isolated renderer test. Run with node scripts/check-study-map-layout.mjs.
// Synthetic lesson cards only. No server, app, personal profile or network.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";
import { captureStudy } from "./study-layout-capture.mjs";

const root = resolve(import.meta.dirname, "..");
const styles = ["study", "learning-map", "review"].map(name =>
	readFileSync(join(root, "components/study", name + ".css"), "utf8")).join("\n");
const fixture = await build({
	stdin: {
		resolveDir: root, loader: "tsx",
		contents: `
			import {createRoot} from "react-dom/client";
			import {useState} from "react";
			import {LearningMap} from "./components/study/learning-map";
			import {gradeReviewAttempt, DAY_MS} from "./components/study/review-engine";
			const cards = [], records = {};
			const now = Date.now();
			["Friction", "Free fall", "Energy", "Springs", "W".repeat(64)].forEach((topic, group) => {
				for (let i = 0; i < (group === 4 ? 1 : 2); i++) {
					const id = group+"-"+i;
					const hit = group > 0 || i > 0;
					const card = {id, topic, topicId:String(group), lesson:"Forces and motion",
						question:"In trial " + i + ", which way does the block move?", options:["Left","Right","It stays still"],
						selected:[hit ? 0 : 1], correct:[0], correctBefore:hit, explanation:"The net force points left.",
						confidence:group === 0 ? 0.9 : 0.65, attemptedAt:now-4*DAY_MS};
					cards.push(card);
					if (group === 2 || group === 3) {
						const grade = (time, previousRecord) => gradeReviewAttempt({card, now:time, previousRecord, selected:[0]}).record;
						records[id] = grade(now, group===3 ? grade(now - DAY_MS) : undefined);
					}
				}
			});
			function Fixture() {
				const [results, save] = useState(records);
				return <LearningMap cards={cards} records={results} unavailable={false} command={null}
					onGrade={(id,record) => save({...results, [id]:record})} onRefresh={()=>{}} onLeave={()=>{}}/>;
			}
			createRoot(document.querySelector(".study-body")).render(<Fixture/>);
		`,
	},
	// Use the real browser exports for review text and speech. esbuild
	// otherwise evaluates an unrelated server-only coverage hash.
	plugins:[{name:"review-text", setup(builder) {
		builder.onLoad({filter:/\/src\/core\/index\.ts$/}, () => ({
			contents: [
				'export {readContentSpans} from "./content-reader.ts";',
				'export {parseComposerTokens} from "./composer-tokens.ts";',
				'export {filePathLabel, isDirectoryReference} from "./file-paths.ts";',
				'export {citationLabel} from "./citations.ts";',
				'export {formatVoiceWork, originalUnit, reviseMotion, spokenScalar} from "./voice-math.ts";',
				'export {parseVariableTarget as voiceVariable} from "./voice-math/parser.ts";',
			].join("\n"), resolveDir:join(root,"src/core"), loader:"ts",
		}));
	}}],
	bundle:true, write:false, jsx:"automatic", define: { "process.env.NODE_ENV": '"production"' },
});

const home = mkdtempSync(join(tmpdir(), ".map-fixture-"));
let browser;
try {
	browser = await puppeteer.launch({
		executablePath: process.env.LH_TEST_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		headless: true, userDataDir: join(home, "profile"),
		env: { PATH: process.env.PATH, HOME: home, TMPDIR: home },
		args: ["--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-default-apps"],
	});
	const page = await browser.newPage();
	await page.setOfflineMode(true);
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.setContent(`<!doctype html><html><head><style>
		* { box-sizing: border-box; margin: 0; padding: 0; }
		button { font:inherit; color:inherit; background:none; border:none; }
		:root { color-scheme:light; --background:#fafafa; --foreground:#242424; --card:#fff; --border:#ddd; --muted-foreground:#737373; }
		.dark { color-scheme:dark; --background:#141414; --foreground:#e6e6e6; --card:#1c1c1c; --border:#434343; --muted-foreground:#8d8d8d; }
		body { display:flex; height:100vh; justify-content:end; --font-ui:monospace; --font-prose:system-ui; }
		${styles}
	</style></head><body><aside class="study-panel"><header><button>‹</button><h2>Learning map</h2><span>35 XP</span><button>×</button></header>
	<div class="study-body"></div><footer>Say “back to map”, “scroll down” or “back to lesson”</footer>
	</aside></body></html>`);
	await page.addScriptTag({ content:fixture.outputFiles[0].text });
	await page.waitForSelector(".lmap-topic");
	const sizes = [[320,568],[375,812],[410,820],[768,1024],[1111,744],[1180,820],[1440,900]];
	for (const [width,height] of sizes) {
		await page.setViewport({width,height});
		for (const dark of [false,true]) {
			const issues = await page.evaluate(useDark => {
				document.documentElement.classList.toggle("dark", useDark);
				const viewport = document.querySelector(".study-body");
				viewport.scrollTop = 0;
				const errors = [];
				const bounds = viewport.getBoundingClientRect();
				if (document.querySelector(".lmap-pick .lmap-cta").getBoundingClientRect().bottom > bounds.bottom) errors.push("first challenge hidden");
				for (const el of viewport.querySelectorAll("*")) {
					if (!(el instanceof HTMLElement) || !el.clientWidth) continue;
					const rect = el.getBoundingClientRect();
					if (el.scrollWidth > el.clientWidth + 1 || rect.left < bounds.left || rect.right > bounds.right) errors.push(el.className || el.tagName);
				}
				const stops = [...document.querySelectorAll(".lmap-hills strong")].map(node=>node.getBoundingClientRect());
				if (stops.length !== 4 || stops.some((r,i)=>i && (r.left <= stops[i-1].right || r.top >= stops[i-1].top))) errors.push("station positions");
				viewport.scrollTop = viewport.scrollHeight;
				if (document.querySelector(".lmap-list").getBoundingClientRect().bottom > bounds.bottom) errors.push("last topic unreachable");
				viewport.scrollTop = 0;
				return errors;
			},dark);
			assert.deepEqual(issues, [], width+"×"+height+(dark ? " dark" : " light"));
			if (width===320 || width===1440) await captureStudy(page,"topics-"+(dark?"night-":"day-")+width);
		}
	}
	await page.focus(".lmap-hills button");
	await page.keyboard.press("Enter");
	await page.waitForFunction(() => document.querySelectorAll(".lmap-topic").length === 1);
	await page.focus(".lmap-topic");
	await page.keyboard.press("Enter");
	await page.waitForSelector(".lmap-round");
	await page.click('[data-testid="review-option-A"]');
	await page.waitForFunction(() => document.querySelector(".lmap-round-heading").textContent.includes("Pending"));
	await captureStudy(page,"challenge-feedback");
	await page.click(".lmap-round-heading button");
	assert.equal(await page.$$eval(".lmap-topic", els => els.length),5);
	assert.ok(await page.evaluate(()=>document.activeElement.matches(".lmap-topic") && document.activeElement.textContent.includes("Friction")));
	assert.deepEqual(errors, []);
	console.log("Learning map fits " + sizes.length + " sizes in light and dark. Keyboard filter, challenge and return passed.");
} finally {
	await browser?.close();
	rmSync(home, {recursive:true,force:true});
}

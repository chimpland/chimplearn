// Run with node scripts/check-study-lab-layout.mjs. Render the lab alone in a
// disposable, offline Chromium profile. No server, app shell or lesson data.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";
import { captureStudy } from "./study-layout-capture.mjs";

const root = resolve(import.meta.dirname, "..");
const styles = ["study", "physics-lab"].map(name =>
	readFileSync(join(root, "components/study", name + ".css"), "utf8")).join("\n");
const fixture = await build({
	stdin: {
		resolveDir: root, loader: "tsx",
		contents: `
			import {createRoot} from "react-dom/client";
			import {PhysicsLab} from "./components/study/physics-lab";
			import {scrollLabSection} from "./components/study/navigation";
			window.scrollLabSection = scrollLabSection;
			createRoot(document.querySelector(".study-body")).render(
				<PhysicsLab initialLab="forces" command={null} onEarn={()=>{}} onInsert={()=>{}} />
			);
		`,
	},
	bundle: true, write: false, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});

const home = mkdtempSync(join(tmpdir(), "lab-layout-"));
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
		body { display: flex; height: 100vh; justify-content: end; --font-ui: monospace; --font-prose: system-ui;
			--background: Canvas; --foreground: CanvasText; --card: Canvas; --border: GrayText; --muted-foreground: GrayText; }
		${styles}
	</style></head><body><aside class="study-panel"><header><h2>Physics lab</h2><span>55 XP</span></header>
	<div class="study-body"></div><footer>Say “show predictions”, “show controls” or “back to lesson”</footer>
	</aside></body></html>`);
	await page.addScriptTag({ content: fixture.outputFiles[0].text });
	await page.waitForSelector(".plab-forces");
	await page.focus(".plab-tab[data-active]");
	await page.keyboard.press("ArrowLeft");
	await page.waitForSelector('.plab[data-lab="carts"]');
	await page.keyboard.press("ArrowRight");
	await page.waitForSelector(".plab-forces");
	await page.click(".plab-milestone-btn");
	await page.focus('.plab-params input[max="1"]');
	await page.keyboard.press("ArrowUp");
	await page.waitForFunction(() => document.querySelector(".plab-force-summary").textContent.includes("10.01 N right"));
	await page.keyboard.press("ArrowDown");
	await page.focus(".plab-option:first-child");
	await page.keyboard.press("End");
	await page.waitForSelector('.plab-option:last-child[aria-checked="true"]');
	await page.click(".plab-challenge-actions button");
	await page.waitForSelector(".plab-reveal-box");
	await page.click(".plab-tabs-row > button");
	await page.waitForSelector(".plab-help");
	const sizes = [[320, 568], [375, 812], [390, 844], [768, 1024], [1024, 768], [1111, 744], [1180, 820], [1366, 1024], [1440, 900]];
	for (const [width, height] of sizes) {
		await page.setViewport({ width, height });
		for (const scheme of ["light", "dark"]) {
			const result = await page.evaluate(theme => {
				document.documentElement.style.colorScheme = theme;
				const panel = document.querySelector(".study-panel").getBoundingClientRect();
				const body = document.querySelector(".study-body");
				body.scrollTop = 0;
				const svg = document.querySelector(".plab-forces");
				const bounds = svg.getBoundingClientRect();
				const issues = [];
				for (const node of body.querySelectorAll("*")) {
					if (!(node instanceof HTMLElement)) continue;
					const rect = node.getBoundingClientRect();
					if (node.scrollWidth > node.clientWidth + 1 || rect.left < panel.left - 1 || rect.right > panel.right + 1) {
						issues.push("overflow " + node.className);
					}
				}
				for (const text of svg.querySelectorAll("text")) {
					const rect = text.getBoundingClientRect();
					if (rect.left < bounds.left || rect.right > bounds.right || rect.top < bounds.top || rect.bottom > bounds.bottom) {
						issues.push("clipped " + text.textContent);
					}
				}
				if (svg.querySelectorAll("[data-force]").length !== 4) issues.push("missing push arrows");
				const arrow = name => svg.querySelector('[data-force="' + name + '"]').getBoundingClientRect();
				const push = arrow("push"), friction = arrow("friction");
				if (push.left <= friction.right || arrow("normal").bottom >= arrow("weight").top) issues.push("wrong direction");
				if (Math.abs(push.width / friction.width - 30 / 19.6) > 0.001) issues.push("unequal force scales");
				const controls = body.querySelector(".plab-param-grid");
				window.scrollLabSection(body, ".plab-params");
				const visible = body.getBoundingClientRect();
				const sliders = controls.getBoundingClientRect();
				if (sliders.bottom > visible.bottom + 1 || sliders.top < visible.top) issues.push("controls unreachable");
				if (innerHeight >= 744 && arrow("push").top < visible.top) {
					issues.push("push arrow hidden above sliders");
				}
				body.scrollTop = body.scrollHeight;
				if (body.querySelector(".plab-reveal-box").getBoundingClientRect().bottom > visible.bottom + 1) {
					issues.push("explanation unreachable");
				}
				return { issues, panelWidth: panel.width };
			}, scheme);
			const size = width + "×" + height + " " + scheme;
			const expected = width <= 1110 ? Math.min(410, width) : Math.min(454, Math.max(368, width * 0.33));
			assert.ok(Math.abs(result.panelWidth - expected) < 1, size);
			assert.deepEqual(result.issues, [], size);
			if (width === 320 || width === 1440) {
				await captureStudy(page, "forces-prediction-" + scheme + "-" + width);
				await page.$eval(".study-body", node => node.scrollTop = 0);
				await captureStudy(page, "forces-" + scheme + "-" + width);
			}
		}
	}
	assert.deepEqual(errors, []);
	console.log("Lab fits " + sizes.length + " viewport sizes in both light and dark.");
} finally {
	await browser?.close();
	rmSync(home, { recursive: true, force: true });
}

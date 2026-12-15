import { mkdirSync } from "node:fs";
import { join } from "node:path";

// Share the offline room harness's opt-in output directory. Capture only
// the fixture, after fonts and the diagram have finished laying out.
export async function captureStudy(page, label) {
	const output = process.env.LH_LAYOUT_OUTPUT;
	if (!output) return;
	mkdirSync(output, { recursive: true });
	await page.evaluate(async () => {
		await document.fonts.ready;
		await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
	});
	const panel = await page.$(".study-panel");
	await panel.screenshot({ path: join(output, label + ".png") });
}

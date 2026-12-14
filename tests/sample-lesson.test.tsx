import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { SampleLesson, SampleLessonEntry } from "../components/sample-lesson";
import { activities } from "../components/study/navigation";
import { parseVoiceAction } from "../components/voice-commands";

const { registerTutorial } = createRequire(import.meta.url)("../electron/tutorial.cjs");

test("only a trusted, displayed lesson consumes the once-per-profile opening", () => {
	const directory = mkdtempSync(join(tmpdir(), "chimplearn-sample-"));
	const trusted = {};
	function launch() {
		type Handler = (event: object, action: string) => boolean;
		let send!: Handler;
		registerTutorial({
			directory, trusted: (event: object) => event === trusted,
			ipcMain: { handle(channel: string, handler: Handler) {
				assert.equal(channel, "lh:tutorial");
				send = handler;
			}},
		});
		return (action: string, event = trusted) => send(event, action);
	}
	try {
		const first = launch();
		assert.equal(first("pending", {}), false);
		assert.equal(first("seen", {}), false);
		assert.equal(first("../../bad"), false);
		assert.equal(first("pending"), true);
		assert.equal(launch()("pending"), true);
		assert.deepEqual(readdirSync(directory), []);
		assert.equal(first("seen"), true);
		assert.equal(first("seen"), false);
		assert.equal(first("pending"), false);
		assert.deepEqual(readdirSync(directory), ["sample-lesson-seen"]);
		assert.equal(statSync(join(directory, "sample-lesson-seen")).size, 0);
		assert.equal(launch()("pending"), false);
	} finally {
		rmSync(directory, {recursive: true, force: true});
	}
});

test("the home shortcut has no sample notes and the completed example has no live inputs", () => {
	const idle = renderToStaticMarkup(<SampleLessonEntry/>);
	assert.match(idle, /Sample lesson/);
	assert.doesNotMatch(idle, /sample-pointer|runaway banana/);
	const { document } = parseHTML(renderToStaticMarkup(<SampleLesson close={() => {}}/>));
	assert.equal(document.querySelectorAll("form,input,textarea,select,[contenteditable],video,audio,[role=log]").length, 0);
	assert.equal(document.querySelectorAll("article button:not(.sample-finish)").length, 0);
	assert.equal(document.querySelectorAll("[data-sample-stop]").length, document.querySelectorAll("nav button").length);
	assert.ok(document.querySelectorAll(".sample-pointer svg").length >= 8);
	assert.equal(document.querySelectorAll(".sample-thought").length, 2);
	assert.equal(document.querySelectorAll(".sample-choices li[data-result=miss]").length, 1);
	assert.deepEqual(Array.from(document.querySelectorAll(".sample-activities h3"), h => h.textContent),
		activities.map((activity, i) => (i + 1) + ". " + activity.label));
	assert.deepEqual(parseVoiceAction("Submit A with 95 percent confidence.", true), {type:"submitChoice", indices:[0], confidence:95});
	assert.deepEqual(parseVoiceAction("Submit answers A and C.", true), {type:"submitChoice", indices:[0,2]});
});

test("worked numbers come from the voice parser with a separate inference, saved variable and graph", () => {
	const { document } = parseHTML(renderToStaticMarkup(<SampleLesson close={() => {}}/>));
	const equations = Array.from(document.querySelectorAll(".sample-paper ol [data-tex]"), node => node.getAttribute("data-tex"));
	for (const part of [String.raw`= 2\,\text{m/s}^2`, String.raw`= 1\,\text{N}`, "d_1 = 160", "= 40", "v(3) = 2", String.raw`\sqrt{3^2 + 4^2} = 5`]) {
		assert.ok(equations.some(tex => tex?.includes(part)),part);
	}
	assert.deepEqual(Array.from(document.querySelectorAll(".sample-paper small"), el => el.textContent),
		["Calculated", "Inferred · preview only"]);
	assert.match(document.querySelector(".sample-plot figcaption")!.textContent!, /from 9 m to 18 m/);
	assert.equal(document.querySelector(".katex-error"), null);
});

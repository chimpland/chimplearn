import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { SampleLesson } from "../components/sample-lesson";
import { matchesSample, sampleSession, SampleSessionRow } from "../components/sample-session";
import { activities } from "../components/study/navigation";
import { parseVoiceAction } from "../components/voice-commands";

test("the built-in teaching session is discoverable without adding or saving a chat", () => {
	for (const query of ["", "BANANA", "sample", "Runaway lesson"]) {
		assert.ok(matchesSample(query, "all"));
		assert.ok(matchesSample(query, "teach"));
		assert.equal(matchesSample(query, "practice"), false);
	}
	assert.equal(matchesSample("unrelated", "all"), false);
	assert.ok(sampleSession.id.includes("/"), "no collision with a stored single-segment chat");
	const { document } = parseHTML(renderToStaticMarkup(<SampleSessionRow active compact={false} selected={false} onOpen={() => {}}/>));
	const row = document.querySelector('[aria-current="page"]')!;
	assert.equal(row.getAttribute("data-session-id"), sampleSession.id);
	assert.ok(row.textContent?.includes(sampleSession.title));
	assert.ok(row.textContent?.includes("Sample lesson"));
	assert.equal(row.getAttribute("aria-haspopup"), null);
});

test("completed lesson shares session controls and answer cards without a dialog, live draft or submit action", () => {
	const { document } = parseHTML(renderToStaticMarkup(<SampleLesson/>));
	assert.ok(document.querySelector('[data-session-surface] .sample-lesson [aria-label="Reading view"]'));
	assert.ok(document.querySelector('[aria-label="Open sidebar"]'));
	assert.equal(document.querySelector("dialog,[role=dialog],[aria-modal=true],form,textarea,select,[contenteditable],video,audio,[role=log],button[type=submit]"), null);
	assert.equal(document.querySelectorAll("[data-sample-stop]").length, document.querySelectorAll("nav button").length);
	assert.ok(document.querySelectorAll(".sample-pointer svg").length >= 8);
	assert.equal(document.querySelectorAll(".sample-thought").length, 2);
	assert.equal(document.querySelectorAll('[data-testid="answered-card"]').length, 2);
	assert.equal(document.querySelectorAll("[data-missed-check]").length, 1);
	assert.match(document.querySelector('[data-testid="answered-confidence"]')!.textContent!, /95/);
	assert.equal(document.querySelector(".sample-finish")?.getAttribute("href"), "/");
	assert.deepEqual(Array.from(document.querySelectorAll(".sample-activities h3"), h => h.textContent),
		activities.map((activity, i) => (i + 1) + ". " + activity.label));
	assert.deepEqual(parseVoiceAction("Submit A with 95 percent confidence.", true), {type:"submitChoice", indices:[0], confidence:95});
	assert.deepEqual(parseVoiceAction("Submit answers A and C.", true), {type:"submitChoice", indices:[0,2]});
});

test("worked examples expose real notebook navigation, with no edit or include actions", () => {
	const { document } = parseHTML(renderToStaticMarkup(<SampleLesson/>));
	assert.equal(document.querySelectorAll(".sample-paper .voice-paper").length, 5);
	assert.ok(document.querySelector(".voice-value-list button[data-line]"));
	assert.equal(document.querySelectorAll(".sample-paper .voice-graph-link").length, 1);
	assert.ok(document.querySelector('.sample-run-actions button[aria-pressed="false"]'));
	assert.equal(document.querySelector(".sample-comparison"), null);
	assert.equal(document.querySelector("button.voice-index,.voice-origin button"), null);
	const equations = Array.from(document.querySelectorAll(".sample-paper .voice-work [data-tex]"), node => node.getAttribute("data-tex"));
	for (const part of ["= 2\\,\\text{m/s}^2", "= 1\\,\\text{N}", "d_1 = 160", "= 40", "v(3) = 2", "\\sqrt{3^2 + 4^2} = 5"]) {
		assert.ok(equations.some(tex => tex?.includes(part)),part);
	}
	assert.deepEqual(Array.from(document.querySelectorAll(".sample-paper .voice-origin"), el => el.textContent?.trim()),
		["Calculated", "Inferred · preview only"]);
	assert.match(document.querySelector(".sample-plot figcaption")!.textContent!, /from 9 m to 18 m/);
	assert.equal(document.querySelector(".katex-error"), null);
});

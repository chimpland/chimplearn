import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, useContext, type RefObject } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { OpeningDraftProvider, OpeningSheet, useOpeningDraft } from "../components/voice-draft";
import { LessonBookmarks, LessonModeSwitch } from "../components/voice-landing";
import { typedSheet, type Sheet } from "../components/voice-field";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });

test("an unsent opening belongs to this window and survives a trip away from the editor", async () => {
	const root = createRoot(document.createElement("div"));
	let draft!: ReturnType<typeof useOpeningDraft>;
	let source!: RefObject<Sheet | null>;
	function Editor() {
		draft = useOpeningDraft();
		source = useContext(OpeningSheet)!;
		return null;
	}
	const render = (editor: boolean, profile = "one") => act(async () => {
		root.render(<OpeningDraftProvider key={profile}>{editor && <Editor/>}</OpeningDraftProvider>);
	});
	try {
		await render(true);
		const sheet = typedSheet("v = 12 m/s");
		assert.notEqual(sheet.markdown, sheet.lines[0]);
		const picks = [{ id: "motion", name: "Speed", statement: "Speed is a scalar." }];
		await act(async () => {
			source.current = sheet;
			draft.setText(sheet.markdown);
			draft.setMode("practice");
			draft.setPicks(picks);
		});
		const starter = draft.starter;
		await render(false);
		await render(true);
		assert.deepEqual(source.current, sheet);
		assert.equal(draft.text, sheet.markdown);
		assert.equal(draft.mode, "practice");
		assert.deepEqual(draft.picks, picks);
		assert.equal(draft.starter, starter, "retry retains its original create operation");
		const earlier = draft;
		await act(async () => { draft.setText("A later question"); });
		await act(async () => { earlier.sent(sheet.markdown); });
		assert.equal(draft.text, "A later question", "a late response must not erase a new edit");
		assert.notEqual(draft.starter, starter);
		await act(async () => { draft.sent("A later question"); });
		assert.equal(draft.text, "");
		assert.equal(draft.mode, "teach");
		assert.deepEqual(draft.picks, []);
		assert.equal(source.current, null);
		await act(async () => { draft.setText("Window one"); });
		await render(true, "two");
		assert.equal(draft.text, "");
	} finally {
		await act(async () => root.unmount());
	}
});

test("only saved lessons receive a resume rank, including when a title is blank", () => {
	const lessons = ["", "Wind speed", "Energy", "A fourth entry"].map((title,i) =>
		({ id: String(i), title, updatedAt: i === 1 ? "invalid" : "2026-01-01" }));
	const render = (status: "ready" | "failed" | "loading", saved = lessons) => parseHTML(renderToStaticMarkup(
		<LessonBookmarks lessons={saved} status={status} showSample onOpen={() => {}} onRetry={() => {}}/>
	)).document;
	const ready = render("ready");
	assert.equal(ready.querySelectorAll("nav button").length, 3);
	assert.match(ready.querySelector("nav button")!.textContent!, /ResumeUntitled lesson/);
	assert.equal(ready.querySelectorAll("time").length, 2);
	assert.equal(ready.querySelector("nav [data-testid=open-sample]"), null);
	const fresh = render("ready", []);
	assert.equal(fresh.querySelector("nav,.voice-lesson-number,time"), null);
	assert.match(fresh.querySelector("[data-testid=open-sample]")!.textContent!, /The runaway banana/);
	assert.ok(render("failed").querySelector("[data-testid=retry-recent]"));
	assert.equal(render("failed").querySelector("nav"), null);
	assert.equal(render("loading").querySelector("button"), null);
});

test("the writer offers a single active lesson mode and locks both choices during creation", () => {
	for (const mode of ["teach", "practice"] as const) {
		const { document } = parseHTML(renderToStaticMarkup(<LessonModeSwitch mode={mode} onChange={() => {}} disabled/>));
		assert.equal(document.querySelectorAll('button[aria-pressed="true"]').length, 1);
		assert.equal(document.querySelector('[aria-pressed="true"]')!.getAttribute("data-testid"), "home-mode-" + mode);
		assert.equal(document.querySelectorAll("button[disabled]").length, 2);
	}
});

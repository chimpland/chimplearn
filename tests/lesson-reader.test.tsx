import React, { act, useState } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { lessonSections, navigateSection } from "../components/lesson-reader.tsx";
import { notebookTabTargets } from "../components/field-cycle.ts";
import { VoiceField } from "../components/voice-field.tsx";
import { VoiceSession } from "../components/voice-session.tsx";
import type { Dictation } from "../components/dictation.tsx";
import type { VoiceTarget } from "../components/voice-capture.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window:dom.window, document:dom.document, HTMLElement:dom.window.HTMLElement,
	React, IS_REACT_ACT_ENVIRONMENT:true });

function fixture() {
	const viewport = document.createElement("article");
	viewport.innerHTML = '<h1>Session title</h1><div class="lh-prose"><h2>Private draft</h2></div>' +
		'<div class="lh-source-passage"><div class="lh-prose"><h1>One</h1>' +
		'<h2>Test <span class="katex" data-tex="v(t)">duplicate math</span><button>Copy</button></h2>' +
		'<h2>Final check</h2><div hidden><h3>Hidden</h3></div></div></div>';
	viewport.scrollTop = 0;
	const bounds = (top:number) => ({ top } as DOMRect);
	viewport.getBoundingClientRect = () => bounds(0);
	viewport.scrollTo = ((options: ScrollToOptions) => {
		viewport.scrollTop = Math.max(0, Math.min(200, options.top ?? 0));
	}) as HTMLElement["scrollTo"];
	const positions = [16,350,600];
	const sections = lessonSections(viewport);
	sections.forEach(({node},i)=>{ node.getBoundingClientRect = () => bounds(positions[i]! - viewport.scrollTop); });
	const context = {current:{scrollRef:Object.assign(() => {}, {current:viewport}),stopScroll(){}}};
	const modes:boolean[] = [];
	const navigate = (text:string) => navigateSection(text, viewport, context, on=>modes.push(on));
	return {viewport, sections, modes, navigate};
}

test("section navigation uses only visible tutor headings and survives a clamped last screen", () => {
	const {viewport, sections, modes, navigate} = fixture();
	assert.deepEqual(sections.map(section=>section.title),["One","Test v(t)","Final check"]);
	assert.match(viewport.textContent!,/duplicate mathCopy/);
	assert.equal(navigate("Next section?"),"");
	assert.equal(viewport.scrollTop,200);
	assert.equal(navigate("Next section."),"");
	assert.equal(navigate("Next section."),"No later section.");
	assert.equal(navigate("Previous section."),"");
	assert.equal(navigate("Previous section."),"");
	assert.equal(viewport.scrollTop,0);
	assert.equal(navigate("Go to section three."),"");
	assert.equal(navigate("Previous section."),"");
	viewport.scrollTop = 0;
	assert.equal(navigate("Previous section."),"No earlier section.");
	for (const words of ["Go to section eleven.", "Go to section twenty-three?", "Go to section 104"]) {
		assert.match(navigate(words)!,/from 1 to 3/);
	}
	assert.equal(navigate("Reading view?"),"");
	assert.equal(navigate("Switch to wide view."),"");
	assert.deepEqual(modes,[true,false]);
	for (const words of ["In the next section.","Next section and submit answer.","literal reading view","Go to section two of the chapter."]) {
		assert.equal(navigate(words),undefined);
	}
});

test("lesson jumps never enter a draft or consume a pending model instruction or response", async t => {
	const {navigate,modes}=fixture();
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let target!: VoiceTarget;
	const recorder = { active:true, destinationId:"main", phase:"recording",
		claimVoice:(editor:VoiceTarget) => {target=editor;return ()=>{};}, cancel:()=>target.end() } as unknown as Dictation;
	const say = async (line:string) => act(async ()=>{ target.final(line); });
	let sent = 0, answer = "My draft.";
	const requests:string[] = [];
	let resolve!: (reply:Response)=>void;
	t.mock.method(globalThis,"fetch", async (_url:string, init:RequestInit)=>{
		requests.push(JSON.parse(String(init.body)).instruction);
		return new Promise<Response>(accept=>{resolve=accept;});
	});
	function Draft() {
		const [value,set] = useState(answer);
		return <VoiceSession chatId="test" recorder={recorder} navigateLesson={navigate}>
			<VoiceField kind="answer" value={value} onChange={text=>{answer=text;set(text);}} onSubmit={()=>sent++}>
				<span/>
			</VoiceField>
		</VoiceSession>;
	}
	try {
		await act(async()=>root.render(<Draft/>));
		await say("Next section?");
		await say("Go to section eleven.");
		await say("Edit my work.");
		await say("Reading view.");
		assert.deepEqual(requests,[]);
		await say("Fix punctuation.");
		await say("Wide view.");
		await say("Go to section three.");
		assert.deepEqual(requests,["Fix punctuation."]);
		assert.equal(answer,"My draft.");
		await act(async()=>resolve(Response.json({lines:["My revised draft."]})));
		assert.equal(answer,"My revised draft.");
		await say("Pause.");
		await say("Reading view.");
		assert.deepEqual(modes,[true,false]);
		assert.equal(sent,0);
	} finally {
		await act(async()=>root.unmount());
		host.remove();
	}
});

test("Tab uses the live notebook editor without replacing citation destinations", () => {
	const host=document.createElement("div");
	document.body.append(host);
	host.className="voice-field";
	host.innerHTML='<div class="voice-keyboard" hidden><input></div><textarea hidden class="voice-source"></textarea>' +
		'<div hidden class="voice-native"><div data-file-path-input></div></div><button aria-label="Edit spoken lines"></button>';
	const input=host.querySelector<HTMLElement>("[data-file-path-input]")!;
	const fields=[input];
	try {
		assert.equal(notebookTabTargets(fields)[0],host.querySelector("button"));
		host.querySelector("textarea")!.hidden=false;
		assert.equal(notebookTabTargets(fields)[0],host.querySelector("textarea"));
		host.querySelector<HTMLElement>(".voice-keyboard")!.hidden=false;
		assert.equal(notebookTabTargets(fields)[0],host.querySelector("input"));
		assert.deepEqual(fields,[input]);
	} finally {host.remove();}
});

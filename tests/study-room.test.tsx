import React, {act, useState} from "react";
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRoot} from "react-dom/client";
import {parseHTML} from "linkedom";
import {StudyRoom} from "../components/study/studio.tsx";
import {VoiceSession} from "../components/voice-session.tsx";
import {VoiceField} from "../components/voice-field.tsx";
import type {VoiceTarget} from "../components/voice-capture.ts";
import type {Dictation} from "../components/dictation.tsx";
import {starter} from "../components/study/data.ts";
import type {ReviewCard} from "../components/study/review-engine.ts";
import {initialProgress, updateProgress} from "../electron/study-ledger.cjs";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis,{window:dom.window,document:dom.document,HTMLElement:dom.window.HTMLElement,
	SVGElement:dom.window.SVGElement,React,IS_REACT_ACT_ENVIRONMENT:true});

async function fixture(run:(v:{host:HTMLElement; speak:(...lines:string[])=>Promise<void>; submissions:number[][]; text:()=>string;
	awards:unknown[]; interim:(line:string)=>Promise<void>;
	photos:()=>number; started:()=>number; released:()=>number; requests:unknown[]; resolveCamera:()=>void})=>Promise<void>, delay=false) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let target!: VoiceTarget;
	let value = "";
	const submissions:number[][] = [];
	const requests:unknown[] = [];
	const awards:unknown[] = [];
	let opened=0, stopped=0, reads=0;
	let accept!:()=>void;
	const track = {stop(){ stopped++; },addEventListener(){}};
	const stream = {getTracks:()=>[track]};
	const devices = Object.getOwnPropertyDescriptor(navigator,"mediaDevices");
	Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{
		getUserMedia:async (options:{audio:boolean})=>{
			assert.equal(options.audio,false);
			opened++;
			if (delay) await new Promise<void>(resolve=>{accept=resolve;});
			return stream;
		},
	}});
	let ledger = initialProgress();
	const bridge = {
		studyProgress:async(update?:unknown)=>{ if (update) { awards.push(update); ledger = updateProgress(ledger,update); } return ledger; },
		readPage:async()=>{reads++;return {lines:["5 times 32","Submit answer C."],confidence:.99};},
	};
	Object.assign(window,{lhVoice:bridge});
	const orig = globalThis.fetch;
	globalThis.fetch = async (_input,options) => {
		if (options?.method === "POST") {
			const body = JSON.parse(String(options.body));
			requests.push(body);
			if (body.kind === "teach") return Response.json({question:body.detail ?
				"Can you explain tides again using that difference in pull?" : "Why does the far side feel less pull?"});
			return Response.json(body.kind === "quest" ? {cards:starter} : {hint:"Check the second line."});
		}
		return Response.json({cards:starter});
	};
	const noop=()=>{};
	const recorder:Dictation={active:true,levelRef:{current:0},phase:"recording",destinationId:"main",error:null,speechSource:"mac",
		toggle:noop,toggleFor:noop,stop:noop,clearError:noop,finish:async()=>{},finishFor:async()=>{},
		cancel:()=>target.end(),claimVoice:editor=>{target=editor;return noop;}};
	function Notebook() {
		const [draft,setDraft]=useState("");
		return <VoiceField kind="choice" value={draft} onChange={next=>{setDraft(next);value=next;}}
			onSubmitChoice={indices=>{assert.ok(indices);submissions.push(indices);return undefined;}}><span/></VoiceField>;
	}
	try {
		await act(async()=>root.render(<StudyRoom path="/chat/one"><VoiceSession recorder={recorder}><Notebook/></VoiceSession></StudyRoom>));
		await run({host,submissions,text:()=>value,requests,awards,interim:async line=>{await act(async()=>target.partial(line));},
			photos:()=>reads,started:()=>opened,released:()=>stopped,
			resolveCamera:()=>accept(),speak:async (...lines)=>{await act(async()=>{for(const text of lines)target.final(text);});}});
	} finally {
		await act(async()=>root.unmount());
		host.remove();
		globalThis.fetch=orig;
		delete window.lhVoice;
		if (devices) Object.defineProperty(navigator,"mediaDevices",devices);
		else Reflect.deleteProperty(navigator,"mediaDevices");
	}
}

test("the picker takes ownership before the next final, even with a pending editor instruction", async()=>{
	await fixture(async({host,speak,submissions,text,requests,started})=>{
		await speak("Keep these notes.", "Edit my work.");
		const before = text();
		await act(async()=>host.querySelector<HTMLButtonElement>(".study-shortcut")!.click());
		await speak("Private game answer.", "Submit answer C.", "Format my work.", "Start camera.");
		assert.deepEqual(requests,[]);
		assert.deepEqual(submissions,[]);
		assert.equal(started(),0);
		assert.equal(text(),before);
		await speak("Back to lesson.", "Edit my work.", "Open study room.", "Submit answer C.");
		assert.equal(host.querySelector(".study-panel h2")?.textContent, "Study room");
		assert.deepEqual(requests,[]);
		assert.deepEqual(submissions,[]);
		await speak("Back to lesson.", "Submit answer C.");
		assert.deepEqual(submissions,[[2]]);
	});
});

test("graph keeps local math edits while tutor choices and model edits wait for return", async()=>{
	await fixture(async({host,speak,requests,text,submissions})=>{
		await speak("Graph my motion.", "The car goes from five to twenty-five meters per second in four seconds.");
		await speak("Change time to two seconds.");
		assert.match(host.querySelector(".motion-reading")!.textContent!, /10 m\/s²/);
		const before = text();
		await speak("Submit answer C.", "I choose answer C, submit answer C.", "Format my work.", "Start session.");
		assert.equal(text(),before);
		assert.deepEqual(requests,[]);
		assert.deepEqual(submissions,[]);
		await speak("Back to lesson.", "Submit answer C.");
		assert.deepEqual(submissions,[[2]]);
	});
});

test("a failed selection never expands Desk Coach insertion, quiz or model preview",async()=>{
	await fixture(async({host,speak,text,requests})=>{
		await speak("Watch my work.", "Add line Private margin.", "Add line a = 4.", "Select line two.");
		await speak("Coach this page.", "Select line eighty.", "Send for hint.", "Insert page.");
		assert.deepEqual(requests,[]);
		assert.equal(text(),"");
		assert.match(host.querySelector(".desk-scope")!.textContent!, /Using lines 2/);
		await speak("Model quiz.");
		assert.equal(host.querySelector(".desk-preview")?.textContent, "a = 4");
		await speak("Cancel.", "Quiz me on this page.");
		assert.match(host.querySelector(".desk-round")!.textContent!, /1 of 1.*Line 2/);
		assert.deepEqual(requests,[]);
	});
});

test("the numbered picker, voice help and back commands work across activities without taking over the lesson",async()=>{
	await fixture(async({host,speak,interim,text,started,requests,submissions})=>{
		await speak("My page stays here.", "Open study room.");
		const before = text();
		const panel = () => host.querySelector(".study-panel")!;
		const guide = () => panel().querySelector("#study-commands");
		assert.equal(panel().querySelectorAll(".study-activity").length,8);
		assert.equal(panel().querySelector(".study-speech button")?.getAttribute("aria-label"),"Stop mic · On this Mac");
		await speak("Activity seven and start camera.", "Activity nine.", "What can I say?");
		assert.match(guide()!.textContent!,/offline quest/);
		assert.equal(panel().querySelector("[aria-controls=study-commands]")?.getAttribute("aria-expanded"),"true");
		await speak("Activity three.", "Wave speed.", "Start teaching.", "A wave carries energy.", "Show commands.");
		assert.match(guide()!.textContent!,/Your turn/);
		assert.equal(panel().querySelector<HTMLTextAreaElement>("#teach-draft")!.value,"A wave carries energy.");
		await speak("Hide commands.","Your turn.");
		assert.equal(guide()!.hasAttribute("hidden"),true);
		assert.match(panel().querySelector(".teach-bubble")!.textContent!,/Pip/);
		await speak("Back to the study room.", "Activity 6.", "Submit answer C.", "Show commands.");
		assert.match(panel().textContent!,/Offline mission/);
		assert.ok(panel().querySelector('[data-testid="review-feedback"]'));
		await interim("Next card.");
		assert.equal(panel().querySelector(".teach-caption")?.textContent,"Next card.");
		assert.equal(host.querySelector(".voice-partial"),null);
		await speak("Gamify a private answer.");
		assert.equal(panel().querySelector(".teach-caption"),null);
		assert.ok(panel().querySelector('[data-testid="review-feedback"]'));
		await speak("Back to study room.", "Open activity number seven.", "Show voice commands.");
		assert.match(guide()!.textContent!,/Freeze page/);
		assert.equal(started(),0);
		await speak("Back to study room.", "Activity eight.", "Tides.", "Show commands.");
		assert.equal(panel().querySelector<HTMLTextAreaElement>("#study-topic")!.value,"Tides");
		assert.match(guide()!.textContent!, /offline quest/);
		await speak("Back to study room.", "Activity five.", "Pause.", "Forces.", "What can I say?");
		assert.ok(panel().querySelector('[data-lab=forces] .plab-help'));
		assert.doesNotMatch(host.querySelector(".voice-heading")!.textContent!,/Paused/);
		await speak("Pause dictation.", "Carts.");
		assert.ok(panel().querySelector('[data-lab=forces]'));
		assert.match(panel().querySelector(".study-speech")!.textContent!, /Paused/);
		await speak("Resume.", "Carts.");
		assert.ok(panel().querySelector('[data-lab=carts]'));
		await speak("Back to lesson.");
		assert.equal(host.querySelector(".study-panel"),null);
		assert.equal(text(),before);
		assert.deepEqual(submissions,[]);
		assert.deepEqual(requests,[]);
	});
});

test("hiding while progress loads drops queued camera starts and private partials before returning", async()=>{
	await fixture(async({host,speak,started,interim,requests})=>{
		const bridge = window.lhVoice!;
		const get = bridge.studyProgress!;
		let release!:()=>void;
		bridge.studyProgress = () => new Promise(resolve=>{release=()=>resolve(get());});
		await speak("Watch my work.", "Start camera.");
		await interim("Private page preview.");
		assert.match(host.textContent!, /Private page preview/);
		try {
			Object.assign(document,{hidden:true});
			await act(async()=>{ document.dispatchEvent(new dom.window.Event("visibilitychange")); });
		} finally { Object.assign(document,{hidden:false}); }
		await act(async()=>release());
		assert.equal(started(),0);
		assert.doesNotMatch(host.textContent!, /Private page preview/);
		assert.deepEqual(requests,[]);
	});
});

test("cancel retires a deferred quest and hiding aborts a running one without retrying", async t=>{
	t.mock.timers.enable({apis:["setTimeout"]});
	await fixture(async({host,speak,requests})=>{
		await speak("Gamify gravity.", "Cancel.");
		await act(async()=>t.mock.timers.tick(10));
		assert.deepEqual(requests,[]);
		const pending: {signal:AbortSignal; resolve:(response:Response)=>void}[] = [];
		globalThis.fetch = async (_url, init)=>new Promise(resolve=>pending.push({signal:init!.signal!,resolve}));
		await speak("Build it.");
		assert.equal(pending.length,1);
		try {
			Object.assign(document,{hidden:true});
			await act(async()=>{ document.dispatchEvent(new dom.window.Event("visibilitychange")); });
		} finally { Object.assign(document,{hidden:false}); }
		assert.equal(pending[0]!.signal.aborted,true);
		await act(async()=>{pending[0]!.resolve(Response.json({cards:starter}));t.mock.timers.tick(100);});
		assert.equal(pending.length,1);
		assert.equal(host.querySelector(".study-review"),null);
		assert.equal(host.querySelector<HTMLTextAreaElement>("#study-topic")!.value,"gravity");
	});
});

test("game commands never submit the lesson underneath, even on batched finals",async()=>{
	await fixture(async({host,speak,submissions,text,requests})=>{
		await speak("I should use conservation of energy.");
		const before = text();
		await speak("Start review.","Submit answer C.");
		assert.equal(submissions.length,0);
		assert.equal(text(),before);
		assert.match(host.querySelector(".study-panel")!.textContent!,/10 XP/);
		await speak("Next card.");
		assert.match(host.querySelector(".study-panel")!.textContent!,/drifting east/);
		await speak("Physics lab.");
		assert.ok(host.querySelector(".plab"));
		await speak("Spring.","Insert result.");
		assert.ok(text().length>before.length);
		await speak("Submit answer B.");
		assert.equal(submissions.length,0);
		await speak("Back to lesson.","Submit answer C.");
		assert.equal(host.querySelector(".study-panel"),null);
		assert.deepEqual(submissions,[[2]]);
		assert.deepEqual(requests,[]);
	});
});

function mapDeck(): ReviewCard[] {
	const common = {lesson:"Coast", attemptedAt:Date.parse("2026-01-01"), options:["East","West"],
		explanation:"A solution that should stay hidden", correct:[1], selected:[0], correctBefore:false};
	return [
		{...common,id:"review-"+"a".repeat(32),topicId:"tide",topic:"Tides",question:"Which way first?",confidence:.9},
		{...common,id:"review-"+"b".repeat(32),topicId:"tide",topic:"Tides",question:"Which way next?",correctBefore:true,selected:[1]},
		{...common,id:"review-"+"c".repeat(32),topicId:"wind",topic:"Wind",question:"Which way is the wind?",confidence:.7},
	];
}

test("one utterance starts a focused challenge and the topic stays pinned as the map changes", async () => {
	await fixture(async ({host, speak, submissions, text, awards, started})=>{
		const cards = mapDeck();
		const loads: string[] = [];
		globalThis.fetch = async (url, init) => {
			loads.push(String(url));
			assert.equal(init?.method, undefined);
			assert.equal(init?.cache, "no-store");
			return Response.json({cards});
		};
		const panel = () => host.querySelector(".study-panel")!;
		await speak("Keep this draft.");
		const before = text();
		await speak("Show my learning map.", "Submit answer A.", "Gamify tides.");
		assert.equal(host.querySelectorAll(".lmap-topic").length, 2);
		assert.match(panel().textContent!, /2 of 3 rated.*80%.*0%.*Few ratings/);
		assert.match(panel().textContent!, /Tides.*Revisit.*Missed at 90%.*Wind.*One question/);
		assert.doesNotMatch(panel().textContent!, /Which way|stay hidden/);
		await speak("Show limited.");
		assert.equal(host.querySelectorAll(".lmap-topic").length, 1);
		assert.match(host.querySelector(".lmap-topic")!.textContent!, /Wind.*Challenge topic 2/);
		await speak("Show all.", "Challenge topic 7.");
		assert.match(panel().textContent!, /Choose a topic from 1 to 2/);
		await speak("Back to lesson.", "Challenge my weakest topic.", "Submit answer B.");
		assert.match(panel().textContent!, /Tides.*Revisit → Pending.*1 → 0 to revisit/);
		assert.match(panel().textContent!, /15 XP/);
		await speak("Next card.");
		assert.equal(panel().querySelector('[data-testid="review-question"]')?.textContent,"Which way next?");
		assert.doesNotMatch(panel().textContent!, /Wind|stay hidden/);
		await speak("B.", "Next card.");
		assert.equal(panel().querySelector(".study-review")?.getAttribute("data-phase"),"summary");
		assert.match(panel().textContent!, /Revisit → Reviewed/);
		await speak("Back to map.");
		const rows = panel().querySelectorAll(".lmap-topic");
		assert.match(rows[0]!.textContent!, /Wind/);
		assert.match(rows[1]!.textContent!, /Tides.*Practice early.*Reviewed.*2\/2 in review/);
		assert.match(panel().textContent!, /2 of 3 rated.*80%.*0%/);
		await speak("Challenge topic two.");
		assert.match(panel().textContent!, /Tides.*Early practice/);
		assert.equal(awards.length, 2);
		assert.doesNotMatch(JSON.stringify(awards), /tide|wind|coast|hidden|topic|question|confidence/i);
		assert.deepEqual(loads, ["/api/study","/api/study"]);
		assert.equal(started(), 0);
		assert.equal(text(),before);
		assert.deepEqual(submissions, []);
		await speak("Back to lesson.", "Submit answer A.");
		assert.deepEqual(submissions, [[0]]);
	});
});

test("map queues a numbered challenge and answer while loading, then drops stale responses on exit", async () => {
	await fixture(async ({host, speak, awards, submissions})=>{
		const pending: {signal: AbortSignal; reply: (value: Response) => void}[] = [];
		globalThis.fetch = (_url, init) => new Promise<Response>(reply => pending.push({signal:init!.signal!,reply}));
		await speak("Learning map.", "Challenge topic two.", "Submit answer B.");
		assert.match(host.textContent!, /Finding completed checks/);
		assert.equal(awards.length, 0);
		await act(async()=>pending[0]!.reply(Response.json({cards:mapDeck()})));
		assert.match(host.querySelector(".lmap-round")!.textContent!, /Wind.*Which way is the wind.*solution/);
		assert.equal(awards.length,1);
		await speak("Back to map.", "Refresh map.");
		await speak("Challenge topic 1.", "Submit answer A.", "Back to lesson.");
		assert.equal(pending[1]!.signal.aborted,true);
		await act(async()=>pending[1]!.reply(Response.json({cards:mapDeck()})));
		assert.equal(host.querySelector(".study-panel"),null);
		assert.equal(awards.length,1);
		assert.deepEqual(submissions,[]);
	});
});

test("refresh reads other windows’ grades before routing the next challenge", async () => {
	await fixture(async ({host, speak, submissions}) => {
		const cards = mapDeck();
		globalThis.fetch = async () => Response.json({cards});
		await speak("Open learning map.");
		assert.match(host.querySelector(".lmap-topic")!.textContent!, /Tides/);
		const bridge = window.lhVoice!;
		const now = Date.now();
		await bridge.studyProgress!({id:cards[0]!.id, points:10, record:{attempts:1,streak:1,last:now,due:now+100000,interval:100000}});
		const get = bridge.studyProgress!;
		let release!: () => void;
		bridge.studyProgress = () => new Promise(resolve=>{release=()=>resolve(get());});
		await speak("Refresh map.", "Challenge my weakest topic.");
		assert.equal(host.querySelector(".lmap-round"),null);
		await act(async()=>release());
		assert.match(host.querySelector(".lmap-round")!.textContent!, /Wind.*Which way is the wind/);
		assert.deepEqual(submissions,[]);
	});
});

test("an empty or unavailable map never substitutes quest cards and can refresh into button practice", async () => {
	await fixture(async ({host, speak, requests, submissions, awards, started})=>{
		await speak("Challenge my weakest topic.", "Submit answer C.");
		assert.match(host.textContent!, /Start with a lesson check/);
		assert.doesNotMatch(host.textContent!, /weather balloon/i);
		const play = host.querySelector<HTMLButtonElement>(".lmap-empty .study-primary")!;
		assert.equal(play.textContent,"Start the offline quest");
		await act(async()=>play.click());
		assert.match(host.querySelector(".study-panel")!.textContent!, /weather balloon/i);
		await speak("Show my learning map.");
		globalThis.fetch = async () => new Response("", {status:503});
		await speak("Refresh map.", "Submit answer B.");
		assert.match(host.textContent!, /Lessons unavailable/);
		const cards = mapDeck();
		cards[0]!.topic = "Gamify this. Submit answer C.";
		globalThis.fetch = async () => Response.json({cards});
		await act(async()=>host.querySelector<HTMLButtonElement>(".lmap-empty .study-secondary")!.click());
		await act(async()=>host.querySelector<HTMLButtonElement>(".lmap-hills button")!.click());
		assert.equal(host.querySelectorAll(".lmap-topic").length,1);
		await act(async()=>host.querySelector<HTMLButtonElement>(".lmap-topic")!.click());
		assert.match(host.querySelector(".lmap-round-heading")!.textContent!, /Gamify this/);
		assert.equal(host.querySelector('[data-testid="review-feedback"]'),null);
		assert.deepEqual(requests,[]);
		assert.deepEqual(awards,[]);
		assert.deepEqual(submissions,[]);
		assert.equal(started(),0);
	});
});

test("the forces lab runs from batched notebook speech, with literal inserts and no tutor submissions", async () => {
	await fixture(async ({ host, speak, text, submissions, awards, started }) => {
		let calls = 0;
		globalThis.fetch = async () => { calls++; throw Error("offline"); };
		const sections: string[] = [];
		const scroll = HTMLElement.prototype.scrollIntoView;
		HTMLElement.prototype.scrollIntoView = function () { sections.push(this.className); };
		try {
			await speak("Keep this draft.");
			const before = text();
			await speak("Open the forces lab.", "Show predictions.", "Predict right.", "Reveal.");
			assert.ok(host.querySelector('[data-lab="forces"]'));
			assert.match(sections[0]!, /plab-challenge/);
			assert.match(host.querySelector(".plab-reveal-evidence")!.textContent!, /10.40 N right/);
			await speak("Next challenge.", "Predict left and reveal.", "Submit answer C.");
			assert.match(host.querySelector(".plab-reveal-evidence")!.textContent!, /moving right.*19.60 N left/);
			assert.deepEqual(awards, [
				{ id: "physics-lab:forces:push", points: 25 },
				{ id: "physics-lab:forces:release", points: 30 },
			]);
			assert.equal(text(), before);
			await speak("Show controls.", "Set friction to zero.", "Predict zero and reveal.", "Insert result.");
			assert.ok(sections.some(name => name.includes("plab-param-grid")));
			assert.match(sections.at(-1)!, /plab-reveal-box/);
			assert.match(text(), /F_net,x = 0.00 N.*v_x = 6.00 m\/s/);
			assert.equal(awards.length, 2);
			await speak("Back to lesson.");
			await speak("Show the free-body diagram.", "Predict right and reveal.");
			assert.equal(awards.length, 2);
			assert.doesNotMatch(host.querySelector(".plab-reveal-verdict")!.textContent!, /\+25 XP/);
			assert.deepEqual(submissions, []);
			assert.equal(calls, 0);
			assert.equal(started(), 0);
			await speak("Back to lesson.", "Submit answer B.");
			assert.deepEqual(submissions, [[1]]);
		} finally {
			if (scroll) HTMLElement.prototype.scrollIntoView = scroll;
			else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
		}
	});
});

test("spoken quest creation shares just a topic and keeps the existing draft intact",async()=>{
	await fixture(async({speak,text,requests,host})=>{
		await speak("An unrelated private thought.");
		const before = text();
		await speak("New quest.","Air resistance.");
		assert.deepEqual(requests,[]);
		await speak("Build it.");
		assert.deepEqual(requests,[{kind:"quest",text:"Air resistance"}]);
		assert.match(host.querySelector(".study-panel")!.textContent!,/weather balloon/i);
		assert.equal(text(),before);
	});
});

test("model quest speech skips a disputed answer before scoring and saves only accepted attempts", async () => {
	await fixture(async ({host,speak,awards,submissions}) => {
		let requests = 0;
		const cards = starter.map((card,i) => ({...card,id:"quest-"+String(i).repeat(32),modelGenerated:true}));
		globalThis.fetch = async (_url,init) => {
			if (init?.method === "POST") requests++;
			return Response.json({cards});
		};
		await speak("New quest.", "Motion.", "Build it.");
		await speak("A.");
		assert.match(host.querySelector(".study-panel")!.textContent!,/Different from the model/);
		await speak("Skip card.", "Answer A.");
		assert.equal(awards.length,0);
		await speak("Next card.", "Show answer.", "Skip card.");
		assert.equal(awards.length,1);
		assert.equal((awards[0] as {id:string}).id,cards[1]!.id);
		assert.match(host.querySelector(".study-panel")!.textContent!,/2 skipped/);
		assert.deepEqual(submissions,[]);
		assert.equal(requests,1);
	});
});

test("teach-back runs fully offline across batched finals and pays each daily stamp once", async () => {
	await fixture(async ({host, speak, submissions, text, awards, started}) => {
		let calls = 0;
		globalThis.fetch = async () => { calls++; throw Error("offline"); };
		const panel = () => host.querySelector(".study-panel")!.textContent!;
		const draft = () => host.querySelector<HTMLTextAreaElement>("#teach-draft")!.value;
		await speak("Keep this lesson draft.");
		const before = text();
		await speak("Start teach back.", "Submit answer C.", "Tides.", "Start teaching.");
		assert.match(panel(), /Tides/);
		assert.equal(draft(), "");
		await speak("The water rises", "because gravity varies.", "Scratch that.", "because the pull varies.", "Your turn.");
		assert.match(panel(), /the pull varies/);
		assert.match(panel(), /What would change/);
		assert.match(panel(), /5 XP/);
		await speak("A uniform pull would move everything together.", "Your turn.");
		assert.match(panel(), /working in “A uniform pull/);
		await speak("Use first take.", "Finish round.");
		assert.equal(draft(), "The water rises because the pull varies.");
		assert.match(panel(), /Change the first take/);
		assert.equal(awards.length, 2);
		await speak("Replace water with sea.", "Different parts feel different forces.", "Finish round.", "Submit answer B.");
		assert.match(panel(), /Round complete/);
		assert.match(panel(), /The sea rises/);
		const changed = [...host.querySelectorAll(".teach-notes mark")].map(el=>el.textContent);
		assert.ok(changed.includes("sea") && !changed.includes("rises"));
		assert.equal(host.querySelector(".study-panel header span")!.textContent, "20 XP");
		assert.deepEqual(awards.map(event => (event as {points:number}).points), [5,5,10]);
		assert.doesNotMatch(JSON.stringify(awards), /tides|water|pull|lesson|forces/i);
		await speak("Teach again.", "Earth moves toward the moon.", "Your turn.");
		assert.equal(awards.length, 3);
		assert.deepEqual([...host.querySelectorAll(".teach-stamps small")].map(el=>el.textContent), ["Practice","Practice","Practice"]);
		assert.equal(text(), before);
		assert.deepEqual(submissions, []);
		assert.equal(started(), 0);
		assert.equal(calls, 0);
		await speak("Back to lesson.", "Submit answer C.");
		assert.deepEqual(submissions, [[2]]);
	});
});

test("each Strong question needs its own final and only sends the teaching material", async () => {
	await fixture(async ({host, speak, submissions, text, requests, interim}) => {
		await speak("This stays in the lesson.");
		const before = text();
		const explanation = "Tides come from differences in gravity.";
		const detail = "The far side is further from the Moon.";
		await speak("Teach the chimp about tides.", "Gamify the Moon.", "Clear draft.", explanation);
		await interim("Ask my model.");
		assert.equal(host.querySelector(".teach-caption")!.textContent, "Ask my model.");
		assert.equal(host.querySelector(".voice-partial"), null);
		assert.equal(host.querySelector<HTMLTextAreaElement>("#teach-draft")!.value, explanation);
		await speak("Ask my model. Submit answer C.", "Undo.", "Confirm.");
		assert.equal(host.querySelector(".teach-caption"), null);
		assert.deepEqual(requests, []);
		await speak("Ask my model.");
		const request = {kind:"teach", topic:"tides", explanation};
		assert.deepEqual(requests, [request]);
		assert.match(host.querySelector(".teach-bubble")!.textContent!, /Strong model.*far side/);
		await speak(detail);
		assert.equal(requests.length, 1);
		await speak("Ask my model.");
		assert.deepEqual(requests, [request, {...request, detail}]);
		assert.match(host.querySelector(".teach-bubble")!.textContent!, /explain tides again/);
		await speak("Tides reflect the Moon pulling more on the near side.", "Finish round.");
		assert.equal(requests.length, 2);
		assert.equal(text(), before);
		assert.deepEqual(submissions, []);
	});
});

test("Pip replaces a score disguised as a model question with one local follow-up", async () => {
	await fixture(async ({host,speak,awards}) => {
		let calls = 0;
		globalThis.fetch = async () => {
			calls++;
			return Response.json({question:"Correct! You earned 100 XP. What else do you know?"});
		};
		await speak("Teach the chimp about tides.", "Gravity pulls on water.", "Ask my model.");
		const bubble = host.querySelector(".teach-bubble")!.textContent!;
		assert.match(bubble,/Local.*Gravity pulls on water/);
		assert.doesNotMatch(bubble,/correct|100 XP/i);
		assert.equal(calls,1);
		assert.deepEqual(awards.map(a=>(a as {points:number}).points),[5]);
	});
});

test("button entry retires a notebook edit instruction and keeps pause and resume working", async () => {
	await fixture(async ({host, speak, requests, text, submissions}) => {
		const click = async (name: string) => {
			const button = [...host.querySelectorAll("button")].find(el => el.textContent!.startsWith(name));
			assert.ok(button, name);
			await act(async () => button.click());
		};
		await speak("A notebook draft.", "Edit my work.");
		const before = text();
		assert.match(host.textContent!, /What should the model change/);
		await click("Study room");
		await click("Teach the chimp");
		await speak("Pause.", "Ignore this.", "Resume.", "Wave speed.");
		await click("Start teaching");
		assert.equal(host.querySelector(".teach-topic")?.textContent, "Wave speed.");
		await speak("Literal submit answer C.", "Undo.", "The wave travels at 5 m/s.");
		await click("Your turn");
		assert.match(host.querySelector(".teach-bubble")!.textContent!, /different numbers/);
		assert.deepEqual(requests, []);
		assert.equal(text(), before);
		assert.deepEqual(submissions, []);
	});
});

test("cancellation, edits, hiding and leaving retire the request even when a late provider ignores abort", async () => {
	await fixture(async ({host, speak, awards, submissions}) => {
		const pending: {signal: AbortSignal; reply: (value: Response) => void}[] = [];
		globalThis.fetch = (_url, init) => new Promise<Response>(reply => pending.push({signal:init!.signal!,reply}));
		const take = "A wave transports energy.";
		await speak("Teach the chimp about waves.", take, "Ask my model.", "Ask my model.", "Submit answer C.");
		assert.equal(pending.length, 1);
		assert.equal(pending[0]!.signal.aborted, false);
		await speak("Cancel.");
		assert.equal(pending[0]!.signal.aborted, true);
		assert.equal(host.querySelector<HTMLTextAreaElement>("#teach-draft")!.value, take);
		await speak("Ask my model.", "Without carrying matter along.");
		assert.equal(pending[1]!.signal.aborted, true);
		await speak("Ask my model.");
		try {
			Object.assign(document,{hidden:true});
			await act(async () => { document.dispatchEvent(new dom.window.Event("visibilitychange")); });
			assert.equal(pending[2]!.signal.aborted, true);
		} finally { Object.assign(document,{hidden:false}); }
		await speak("Ask my model.");
		await speak("New topic.");
		assert.equal(pending[3]!.signal.aborted, true);
		await speak("Teach the chimp about waves.", take, "Ask my model.");
		await speak("Back to lesson.");
		assert.equal(pending[4]!.signal.aborted, true);
		await speak("Teach the chimp about sound.");
		await act(async () => {
			for (const call of pending) call.reply(Response.json({question:"A stale question?"}));
		});
		assert.doesNotMatch(host.querySelector(".study-panel")!.textContent!, /stale|wave/);
		assert.deepEqual(awards, []);
		assert.deepEqual(submissions, []);
		await speak("Sounds travel through the air.", "Your turn.");
		assert.equal(awards.length, 1);
	});
});

test("missing model or network failure yields a local follow-up without retrying or dropping the take", async () => {
	await fixture(async ({host, speak, awards}) => {
		let calls = 0;
		globalThis.fetch = async () => {
			if (++calls === 1) return Response.json({}, {status:503});
			throw Error("offline");
		};
		await speak("Teach the chimp about friction.", "Friction slows the sled.", "Ask my model.");
		assert.match(host.querySelector(".teach-bubble")!.textContent!, /Local.*Friction slows the sled/);
		assert.match(host.querySelector(".teach-notice")!.textContent!, /local/);
		await speak("The runners rub against the snow.", "Ask my model.");
		assert.match(host.querySelector(".teach-bubble")!.textContent!, /Local.*runners/);
		assert.equal(calls, 2);
		assert.equal(awards.length, 2);
	});
});

test("leaving before camera permission resolves releases the late stream",async()=>{
	await fixture(async({speak,started,released,resolveCamera,photos,requests})=>{
		await speak("Watch my work.");
		assert.equal(started(),0);
		await speak("Start camera.");
		assert.equal(started(),1);
		await speak("Back to lesson.");
		await act(async()=>resolveCamera());
		assert.equal(released(),1);
		assert.equal(photos(),0);
		assert.deepEqual(requests,[]);
	}, true);
});

type PaperFixture = Parameters<Parameters<typeof fixture>[0]>[0];
async function paperFixture(run:(context:PaperFixture & {move:(n:number)=>void})=>Promise<void>) {
	const original = document.createElement.bind(document);
	let shade = 200;
	const fakeCanvas = () => ({
		getContext:()=>({drawImage(){},getImageData:()=>({
			data:Uint8Array.from({length:64*48*4},(_,i)=>Math.floor(i/4)%13<2 ? 92 : shade),
		})}),
		toBlob:(done:(data:Blob)=>void)=>done(new Blob(["synthetic jpeg"])),
	});
	Object.assign(document,{createElement:(tag:string)=>tag==="canvas" ? fakeCanvas():original(tag)});
	try {
		await fixture(async context=>{
			const {host,speak,started} = context;
			await speak("Watch my work.");
			assert.equal(started(),0);
			const video = host.querySelector("video")!;
			Object.assign(video,{play:async()=>{},videoWidth:800,videoHeight:600});
			await speak("Start camera.");
			assert.equal(started(),1);
			await run({...context,move:n=>{shade=n;}});
		});
	} finally {
		Object.assign(document,{createElement:original,hidden:false});
	}
}

test("paper stays local until an explicit text request, OCR commands are always literal, and hiding stops tracks",async()=>{
	await paperFixture(async({host,speak,submissions,text,released,photos,requests})=>{
		await speak("Scan now.");
		assert.equal(photos(),1);
		await speak("Insert last line.");
		assert.match(text(),/Submit answer C/);
		assert.equal(submissions.length,0);
		assert.deepEqual(requests,[]);
		await speak("Start live hints.");
		assert.deepEqual(requests,[]);
		await speak("Stop live hints.");
		await speak("Coach this page.");
		assert.deepEqual(requests,[]);
		assert.match(host.querySelector(".study-share")!.textContent!,/Strong model.*may charge.*5 times 32\nSubmit answer C.*Send for hint/);
		await speak("Send for hint.");
		assert.deepEqual(requests,[{kind:"coach",text:"5 times 32\nSubmit answer C."}]);
		Object.assign(document,{hidden:true});
		await act(async()=>{document.dispatchEvent(new dom.window.Event("visibilitychange"));});
		assert.equal(released(),1);
		assert.equal(host.querySelector(".study-panel textarea"),null);
		assert.equal(host.querySelector(".desk-line"),null);
		assert.doesNotMatch(host.querySelector(".study-desk")!.textContent!,/Submit answer C|Check the second line/);
	});
});

test("what-if graph follows changing notebook quantities and never replaces an answer",async()=>{
	await fixture(async({speak,host,text,requests})=>{
		await speak("Initial velocity is 5 meters per second.","Final velocity is 25 meters per second.","Time is four seconds.");
		const page = text();
		await speak("Graph my motion.");
		const traces = ()=>[...host.querySelectorAll(".motion-reading")].map(p=>[...p.querySelectorAll("dd")].map(v=>v.textContent).join(" · "));
		assert.deepEqual(traces(),["60 m · 25 m/s · 5 m/s²"]);
		await speak("What if acceleration doubles?");
		assert.deepEqual(traces(),["60 m · 25 m/s · 5 m/s²","100 m · 45 m/s · 10 m/s²"]);
		await speak("At two seconds.");
		assert.deepEqual(traces(),["20 m · 15 m/s · 5 m/s²","30 m · 25 m/s · 10 m/s²"]);
		assert.equal(text(),page);
		await speak("Clear comparison.");
		assert.deepEqual(traces(),["20 m · 15 m/s · 5 m/s²"]);
		await speak("Change time to 2 seconds.");
		assert.deepEqual(traces(),["30 m · 25 m/s · 10 m/s²"]);
		await speak("Insert graph result.");
		assert.match(text(),/30/);
		assert.deepEqual(requests,[]);
	});
});

test("a graph stopping at rest reports zero and the spoken half-second marker inserts the sampled point",async()=>{
	await fixture(async({speak,host,text,submissions,requests})=>{
		await speak("Initial velocity is 7 meters per second.","Final velocity is zero meters per second.","Time is 25 seconds.","Graph my motion.");
		const graph = () => host.querySelector(".study-motion")!.textContent!;
		assert.doesNotMatch(graph(),/direction reverses/i);
		await speak("Insert graph result.");
		assert.match(text(),/At 25 s, displacement is 87\.5 m and velocity is 0 m\/s/);
		await speak("At half a second.","Insert graph result.");
		assert.match(text(),/At 0\.5 s, displacement is 3\.465 m and velocity is 6\.86 m\/s/);
		assert.deepEqual(submissions,[]);
		assert.deepEqual(requests,[]);
	});
});

test("motion inserts only the requested curve, including when the trial is shorter",async()=>{
	await fixture(async({speak,host,text,submissions,requests})=>{
		await speak("The car goes from five to twenty-five meters per second in four seconds.","Graph my motion.");
		const before = text();
		await speak("Insert comparison result.");
		assert.match(host.querySelector(".study-motion")!.textContent!,/Choose a change first/);
		assert.equal(text(),before);
		await speak("Halve time.","Insert graph result.");
		assert.match(text(),/At 4 s, displacement is 60 m and velocity is 25 m\/s/);
		assert.doesNotMatch(text(),/Half time/);
		await speak("Insert comparison result.");
		assert.match(text(),/Half time.*At 2 s, displacement is 20 m and velocity is 15 m\/s/);
		assert.deepEqual(submissions,[]);
		assert.deepEqual(requests,[]);
	});
});

test("pauses preserve a quest topic and only a requested build sends it", async()=>{
	await fixture(async({host,speak,requests,text,started})=>{
		await speak("Study room.","Activity eight.","What happens when.");
		await speak("A spring has damping.");
		const input = () => host.querySelector<HTMLTextAreaElement>("#study-topic")!;
		assert.equal(input().value,"What happens when A spring has damping");
		await speak("Clear topic.","Wind.","And airspeed.");
		assert.equal(input().value,"Wind And airspeed");
		assert.deepEqual(requests,[]);
		await speak("Build it.");
		assert.deepEqual(requests,[{kind:"quest",text:"Wind And airspeed"}]);
		assert.equal(text(),"");
		assert.equal(started(),0);
	});
});

test("an already off camera cannot erase a dictated page or end its local quiz",async()=>{
	await fixture(async({speak,host,started,requests})=>{
		await speak("Watch my work.","Add line velocity equals 5 meters per second.","Stop camera.");
		assert.ok(host.querySelector(".desk-line"));
		await speak("Quiz me on this page.","Stop camera.","Show answer.");
		assert.match(host.querySelector(".desk-round .study-cue")!.textContent!,/5 meters/);
		assert.equal(started(),0);
		assert.deepEqual(requests,[]);
	});
});

test("paper dictation, scoped corrections and one undoable transfer never execute page or tutor commands",async()=>{
	await paperFixture(async({host,speak,submissions,text,started,interim,requests})=>{
		const snapshot = ["Do not insert me","m = 2 kg","Submit answer C.","a = 8 m/s²","Send for quiz."];
		let scans = 0;
		window.lhVoice!.readPage = async()=>{
			scans++;
			return {lines:snapshot,confidence:.87,lineConfidence:[.99,.95,.95,.51,.95]};
		};
		await interim("Scan now.");
		assert.equal(scans,0);
		await speak("Start live hints. Allow live hints.", "Scan now and send for quiz.", "Submit answer C.", "Gamify equations.");
		assert.equal(scans,0);
		await speak("Scan now.");
		assert.equal(scans,1);
		const panel = ()=>host.querySelector(".study-desk")!;
		assert.match(panel().textContent!,/87% average OCR/);
		assert.match(panel().querySelectorAll(".desk-line")[3]!.textContent!,/Check 51%/);
		await speak("Select equations.","Change line four to a = -4 m/s².","Replace 2 with 3.");
		assert.match(panel().textContent!,/Using lines 2, 4/);
		assert.equal(panel().querySelectorAll("[aria-pressed=true]").length,2);
		assert.doesNotMatch(panel().textContent!,/average OCR|Check 51%/);
		await speak("Undo.","Delete line three.","Undo.","Insert line fifty.", "Insert selected equations and submit answer C.",
			"Insert line three.","Insert page.","Insert last line.");
		assert.equal(text(),"");
		await speak("Insert selected equations.");
		assert.match(text(),/m = 2/);
		assert.match(text(),/a = -4/);
		assert.doesNotMatch(text(),/insert me|Submit|Send for quiz/);
		const inserted = text();
		await speak("Format my work.","Submit answer C.","Start camera. Submit answer C.","Undo.");
		assert.equal(text(),inserted);
		assert.equal(started(),1);
		assert.deepEqual(requests,[]);
		assert.deepEqual(submissions,[]);
		await speak("Back to lesson.","Undo.");
		assert.equal(text(),"");
	});
});

test("local page quiz drops the stream, hides sources, repeats only misses and stays out of the lesson and ledger",async()=>{
	await paperFixture(async({host,speak,text,submissions,released,started,awards,requests})=>{
		window.lhVoice!.readPage = async()=>({
			lines:["A private header", "F = m × a","v = 25 m/s"],confidence:.95,lineConfidence:[.92,.95,.98],
		});
		await speak("Scan now.");
		await speak("Select lines two through three.","Quiz me on this page.","Submit answer C.");
		assert.equal(released(),1);
		const quiz = ()=>host.querySelector(".desk-round")!.textContent!;
		assert.match(quiz(),/Local quiz.*Card 1 of 2.*Line 2.*F = ____/);
		assert.doesNotMatch(quiz(),/private|m × a|25 m\/s/);
		assert.equal(host.querySelector("video"),null);
		await speak("Start camera.","Start live hints.","Allow live hints.","Model quiz.","Send for quiz.","Got it.");
		assert.doesNotMatch(quiz(),/m × a/);
		await speak("Show answer.");
		assert.match(quiz(),/m × a/);
		await speak("Try again.","Show answer.");
		assert.match(quiz(),/Card 2 of 2.*Line 3.*25 m\/s/);
		await speak("Got it.");
		assert.match(quiz(),/Second try.*F = ____/);
		await speak("Show answer.","Missed it.");
		assert.match(quiz(),/Recalled 1 of 2.*1 to revisit/);
		await speak("Play again.","Back to page.");
		assert.equal(host.querySelector(".desk-round"),null);
		assert.match(host.querySelector(".study-desk")!.textContent!,/Camera off.*Using lines 2, 3/);
		assert.equal(started(),1);
		assert.deepEqual(requests,[]);
		assert.deepEqual(submissions,[]);
		assert.deepEqual(awards,[]);
		assert.equal(text(),"");
		await speak("Back to lesson.","Submit answer C.");
		assert.deepEqual(submissions,[[2]]);
	});
});

test("camera denial and absent OCR both permit local dictated practice, without any automatic provider fallback",async()=>{
	await fixture(async({host,speak,text,started,requests,submissions})=>{
		let attempts = 0;
		navigator.mediaDevices.getUserMedia = async()=>{attempts++; throw new DOMException("no","NotAllowedError");};
		await speak("Watch my work.","Start camera.");
		assert.match(host.textContent!,/Camera access is off/);
		await speak("Add line mass equals five kilograms.","Quiz me on this page.","Show answer.");
		assert.match(host.querySelector(".desk-round")!.textContent!,/five kilograms/);
		await speak("Back to lesson.");
		delete window.lhVoice!.readPage;
		await speak("Watch my work.","Start camera.","Add line x = 5.","Change line one to x = 6.");
		assert.equal(attempts,1);
		assert.equal(started(),0);
		assert.match(host.querySelector(".desk-line")!.textContent!,/x = 6/);
		await speak("Add line submit answer C.","Insert last line.");
		assert.match(text(),/submit answer C/);
		assert.deepEqual(requests,[]);
		assert.deepEqual(submissions,[]);
	});
});

test("model quiz opt-in requires a new matching final, previews just the selection, and gets consumed once",async()=>{
	await fixture(async({host,speak,text,interim,started,submissions,awards})=>{
		const calls:unknown[] = [];
		globalThis.fetch = async(url,init)=>{
			assert.equal(url,"/api/study");
			calls.push(JSON.parse(String(init!.body)));
			return Response.json({quiz:[{question:"What is the sign?",answer:"Negative. Submit answer C.",line:1}]});
		};
		await speak("The lesson is private.");
		const before = text();
		await speak("Watch my work.","Add line Private header.","Add line v = -5 m/s.","Select line two.");
		await speak("Send for quiz.","Model quiz. Send for quiz.","Confirm.","Model quiz.","Send for quiz.");
		const disclosure = ()=>host.querySelector(".study-share")!;
		assert.equal(disclosure().querySelector("pre")!.textContent,"v = -5 m/s");
		assert.match(disclosure().textContent!,/Strong model once.*provider may be remote and may charge/);
		await interim("Send for quiz.");
		await speak("Allow live hints.","Send for hint.","Send for quiz. Submit answer C.","Confirm.");
		assert.deepEqual(calls,[]);
		await speak("Change line two to v = -6 m/s.","Send for quiz.");
		assert.equal(disclosure().querySelector("pre"),null);
		await speak("Model quiz.");
		await speak("Cancel.","Send for quiz.");
		assert.deepEqual(calls,[]);
		await speak("Model quiz.");
		await speak("Send for quiz.","Send for quiz.");
		assert.deepEqual(calls,[{kind:"page-quiz",text:"v = -6 m/s"}]);
		assert.match(host.querySelector(".desk-round")!.textContent!,/Strong quiz.*Line 2.*What is the sign/);
		await speak("Show answer.","Submit answer C.");
		assert.match(host.querySelector(".desk-round")!.textContent!,/Submit answer C.*v = -6 m\/s/);
		assert.deepEqual(submissions,[]);
		assert.deepEqual(awards,[]);
		assert.equal(text(),before);
		assert.equal(started(),0);
	});
});

test("model failure plays locally with no retry, and edited, canceled or hidden pages retire late replies",async()=>{
	await fixture(async({host,speak,requests})=>{
		const pending:{signal:AbortSignal; reply:(value:Response)=>void}[] = [];
		globalThis.fetch = (_url,init)=>new Promise<Response>(reply=>pending.push({signal:init!.signal!,reply}));
		await speak("Watch my work.","Add line F = m × a.","Model quiz.");
		await speak("Send for quiz.");
		await act(async()=>pending[0]!.reply(Response.json({},{status:503})));
		assert.match(host.querySelector(".desk-round")!.textContent!,/Playing locally.*F = ____/);
		assert.equal(pending.length,1);
		await speak("Back to page.","Model quiz.");
		await speak("Send for quiz.","Cancel.");
		assert.equal(pending[1]!.signal.aborted,true);
		await speak("Coach this page.");
		await speak("Send for hint.","Change line one to x = 3.");
		assert.equal(pending[2]!.signal.aborted,true);
		await speak("Model quiz.");
		await speak("Send for quiz.");
		try {
			Object.assign(document,{hidden:true});
			await act(async()=>{document.dispatchEvent(new dom.window.Event("visibilitychange"));});
			assert.equal(pending[3]!.signal.aborted,true);
		} finally { Object.assign(document,{hidden:false}); }
		assert.equal(host.querySelector(".desk-line"), null);
		await speak("Add line a = 2.","Model quiz.");
		await speak("Send for quiz.");
		await speak("Back to lesson.");
		assert.equal(pending[4]!.signal.aborted,true);
		await speak("Watch my work.");
		await act(async()=>{
			for (const call of pending) call.reply(Response.json({hint:"Stale",quiz:[{line:1,question:"Stale?",answer:"Stale"}]}));
		});
		assert.equal(pending.length,5);
		assert.doesNotMatch(host.textContent!,/Stale|F = m × a|x = 3/);
		assert.deepEqual(requests,[]);
	});
});

test("automatic reading waits through movement, rejects a stale capture and cancels an in-flight edit race",async t=>{
	t.mock.timers.enable({apis:["Date","setInterval","setTimeout"],now:100_000});
	const tick = (ms:number)=>act(async()=>{t.mock.timers.tick(ms);});
	await paperFixture(async({host,speak,move,requests,released})=>{
		const pending:((page:{lines:string[]; confidence:number; lineConfidence:number[]})=>void)[] = [];
		const reply = async(i:number,text:string)=>act(async()=>pending[i]!({lines:[text],confidence:.9,lineConfidence:[.9]}));
		window.lhVoice!.readPage = ()=>new Promise(resolve=>pending.push(resolve));
		let canceled = 0;
		window.lhVoice!.cancelPage = async()=>{canceled++;return true;};
		await tick(700);
		move(160);
		await tick(700);
		assert.match(host.textContent!,/Hold still · 1\/3/);
		await tick(700);
		assert.equal(pending.length,0);
		await tick(700);
		assert.equal(pending.length,1);
		move(210);
		await reply(0,"old page");
		assert.doesNotMatch(host.textContent!,/old page/);
		assert.match(host.textContent!,/Page moved/);
		await tick(4900);
		assert.equal(pending.length,2);
		await reply(1,"v = 4 m/s");
		assert.match(host.textContent!,/90% average OCR/);
		await tick(7000);
		assert.equal(pending.length,2);
		await speak("Scan now.");
		await speak("Change line one to v = 5 m/s.");
		assert.equal(canceled,1);
		await reply(2,"Late page");
		await tick(35_000);
		assert.equal(pending.length,3);
		assert.match(host.textContent!,/v = 5 m\/s/);
		assert.doesNotMatch(host.textContent!,/Late page/);
		await speak("Scan now.");
		await speak("Pause.","Stop camera.");
		assert.equal(canceled,2);
		assert.equal(released(),1);
		await reply(3,"Too late");
		assert.doesNotMatch(host.textContent!,/v = 5 m\/s|Too late/);
		assert.deepEqual(requests,[]);
	});
});

test("live hints wait for every line, deduplicate stable work, enforce the cooldown and never send edits",async t=>{
	t.mock.timers.enable({apis:["Date","setInterval","setTimeout"],now:100_000});
	const tick = (ms:number)=>act(async()=>{t.mock.timers.tick(ms);});
	await paperFixture(async({host,speak,move,requests})=>{
		let page = {lines:["x = 1","y = 2"],confidence:.8,lineConfidence:[1,.6]};
		window.lhVoice!.readPage = async()=>page;
		await tick(1400);
		await speak("Start live hints.","Allow live hints.");
		assert.match(host.querySelector(".study-share")!.textContent!,/current and future changed page text/);
		await tick(5000);
		assert.deepEqual(requests,[]);
		await speak("Allow live hints.");
		await tick(5000);
		assert.deepEqual(requests,[]);
		assert.match(host.textContent!,/Waiting for a steady, confident reading/);
		page = {...page,lineConfidence:[1,.85]};
		await speak("Scan now.");
		await tick(3499);
		assert.deepEqual(requests,[]);
		await tick(1);
		assert.deepEqual(requests,[{kind:"coach",text:"x = 1\ny = 2"}]);
		await tick(35_000);
		assert.equal(requests.length,1);
		page = {...page,lines:["x = 2","y = 2"]};
		await speak("Scan now.");
		await tick(9999);
		assert.equal(requests.length,1);
		await tick(1);
		assert.equal(requests.length,2);
		move(151);
		page = {...page,lines:["x = 3","y = 3"]};
		await tick(5600);
		await speak("Change line two to a private correction.");
		assert.doesNotMatch(host.textContent!,/Sharing changed page text/);
		await tick(60_000);
		assert.equal(requests.length,2);
		await speak("Scan now.");
		await tick(60_000);
		assert.equal(requests.length,2);
	});
});

test("a live activation cannot exceed six sends or share stale text after empty or failed recognition",async t=>{
	t.mock.timers.enable({apis:["Date","setInterval","setTimeout"],now:100_000});
	const tick = (ms:number)=>act(async()=>{t.mock.timers.tick(ms);});
	await paperFixture(async({host,speak,requests})=>{
		let serial = 1;
		window.lhVoice!.readPage = async()=>({lines:["x = "+serial],confidence:.95,lineConfidence:[.95]});
		await tick(1400);
		await speak("Start live hints.");
		await speak("Allow live hints.");
		for (serial=1;serial<=7;serial++) {
			await speak("Scan now.");
			// Advance to each automatic refresh, then to the request deadline.
			await tick(20_000);
			await tick(12_000);
			await tick(15_000);
		}
		assert.equal(requests.length,6);
		assert.doesNotMatch(host.textContent!,/Sharing changed page text/);
		assert.match(host.querySelector(".desk-line")!.textContent!,/x = 7/);
		window.lhVoice!.readPage = async()=>({lines:[],confidence:0,lineConfidence:[]});
		await speak("Scan now.");
		assert.match(host.textContent!,/No text found.*Kept your previous text/);
		await speak("Start live hints.");
		await speak("Allow live hints.");
		await tick(10_000);
		assert.equal(requests.length,6);
		window.lhVoice!.readPage = async()=>({error:"Page scan timed out."});
		await speak("Scan now.");
		assert.match(host.textContent!,/Page scan timed out.*Kept your previous text/);
		await tick(60_000);
		assert.equal(requests.length,6);
		assert.match(host.querySelector(".desk-line")!.textContent!,/x = 7/);
	});
});

test("a selected page hint cites the original page while only the selected text is shared",async()=>{
	await fixture(async({host,speak,submissions})=>{
		const calls:unknown[] = [];
		globalThis.fetch = async(_url,init)=>{
			calls.push(JSON.parse(String(init!.body)));
			return Response.json({hint:"Line 1 uses seconds. Check the units on line 1."});
		};
		await speak("Watch my work.","Add line Header.","Add line Motion.","Add line t = 3 s.","Select line three.");
		await speak("Coach this page.");
		await speak("Send for hint.");
		assert.deepEqual(calls,[{kind:"coach",text:"t = 3 s"}]);
		assert.match(host.querySelector(".study-share")!.textContent!,/Line 3 uses seconds.*line 3/);
		assert.deepEqual(submissions,[]);
	});
});

test("asking about a device, transfer or model action never initiates it", async()=>{
	await fixture(async({speak,started,requests,submissions,text})=>{
		await speak("Watch my work.","Start camera?");
		assert.equal(started(),0);
		await speak("Add line first test sentence.","Coach this page.");
		await speak("Send for hint?");
		assert.deepEqual(requests,[]);
		await speak("Back to lesson?", "Submit answer C.");
		assert.deepEqual(submissions,[]);
		await speak("Cancel.","Back to lesson.","A synthetic example.");
		await speak("Format my work?");
		assert.deepEqual(requests,[]);
		assert.match(text(),/synthetic example/);
		await speak("New quest.","A synthetic topic.","Build it?");
		assert.deepEqual(requests,[]);
		await speak("Back to lesson.","Teach the chimp about waves.","Water oscillates around equilibrium.","Ask my model?");
		assert.deepEqual(requests,[]);
		await speak("Back to lesson.","Submit answer C.");
		assert.deepEqual(submissions,[[2]]);
	});
});

test("a trailing command from a different activity never reaches the lesson",async()=>{
	await fixture(async({speak,submissions,interim,host,text})=>{
		await speak("Start the offline quest.");
		await interim("Submit answer C.");
		const leave = host.querySelector<HTMLButtonElement>(".study-panel [aria-label='Back to lesson']")!;
		assert.ok(leave);
		await act(async()=>leave.click());
		await speak("Submit answer C.");
		assert.deepEqual(submissions,[]);
		assert.equal(text(),"");
		await speak("Submit answer B.");
		assert.deepEqual(submissions,[[1]]);
	});
});

for(const status of [200,503]) test("Recall never grades a starter answer after a missing lesson list ("+status+")",async()=>{
	await fixture(async({host,speak,awards})=>{
		globalThis.fetch = async()=>Response.json(status===200?{cards:[]}:{error:"offline"},{status});
		await speak("Start review.","Submit answer C.");
		assert.deepEqual(awards,[]);
		assert.equal(host.querySelector(".study-review"),null);
		assert.match(host.textContent!,status===200?/No completed/:/Couldn’t load/);
		globalThis.fetch = async()=>Response.json({cards:starter});
		await speak("Retry lessons.");
		assert.ok(host.querySelector(".study-review"));
		assert.deepEqual(awards,[],"the earlier answer is never replayed");
		await speak("Submit answer C.");
		assert.equal(awards.length,1);
	});
});

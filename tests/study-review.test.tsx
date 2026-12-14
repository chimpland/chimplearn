import React, { act } from "react";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { Review, type ReviewProps } from "../components/study/review.tsx";
import { LearningMap } from "../components/study/learning-map.tsx";
import { starter } from "../components/study/data.ts";
import { DAY_MS, type ReviewCard, type ReviewRecord } from "../components/study/review-engine.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window,
	document: dom.document,
	HTMLElement: dom.window.HTMLElement,
	Node: dom.window.Node,
	React,
	IS_REACT_ACT_ENVIRONMENT: true,
});

const PAST = Date.now() - 2 * DAY_MS;

function makeCard(overrides: Partial<ReviewCard> & { id: string }): ReviewCard {
	return {
		lesson: "Chain Rule",
		question: "Find $\\frac{d}{dx}\\sin(2x)$.",
		options: ["$\\cos(2x)$", "$2\\cos(2x)$", "$-2\\cos(2x)$", "$\\sin(2x)$"],
		correct: [1],
		selected: [0],
		explanation: "Multiply the outer derivative $\\cos(2x)$ by the inner derivative $2$.",
		correctBefore: false,
		attemptedAt: PAST,
		...overrides,
	};
}

async function mountReview(
	initialProps: ReviewProps,
	run: (ctx: {
		host: HTMLElement;
		rerender: (next: ReviewProps) => Promise<void>;
	}) => Promise<void>,
) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	const render = async (props: ReviewProps) => {
		await act(async () => {
			root.render(<Review {...props} />);
		});
	};
	try {
		await render(initialProps);
		await run({ host, rerender: render });
	} finally {
		await act(async () => {
			root.unmount();
		});
		host.remove();
	}
}

describe("Review component", () => {
	test("the offline quest teaches each distractor after grading and never preloads a worked solution", async () => {
		const notes = [
			[/seconds cancel/, /mixes units/, null, /seconds squared/],
			[null, /same direction/, /opposite directions/, /diagonal/],
			[/climb rate increases/, /change along each axis/, /reduce the climb rate/, null],
		];
		const descriptions = [/60 metres/, /5 metres per second/, /from 3 to 9/];
		for (const [i, card] of starter.entries()) {
			const props = {cards:[card],records:{},onGrade:()=>{}};
			for (const command of ["A","B","C","D","Show answer"]) {
				await mountReview({...props,command:null}, async ({host,rerender})=>{
					assert.equal(host.querySelector(".study-flight-work"),null);
					await rerender({...props,command:{id:1,text:command}});
					const work = host.querySelector(".study-flight-work")!;
					assert.match(work.querySelector("svg")!.getAttribute("aria-label")!,descriptions[i]!);
					const expected = notes[i]!["ABCD".indexOf(command)];
					if (expected) assert.match(work.querySelector("p")!.textContent!,expected);
					else assert.equal(work.querySelector("p"),null);
				});
			}
		}
	});

	test("a hint or grade followed by a second event before paint keeps the score, retry and summary", async () => {
		const card = makeCard({id:"fast",confidence:.9});
		const grades:number[] = [];
		const props = {cards:[card],records:{},onGrade:(_id:string,_record:ReviewRecord,pts:number)=>grades.push(pts)};
		await mountReview({...props,command:null}, async ({host,rerender})=>{
			const button = (name:string)=>host.querySelector<HTMLButtonElement>('[data-testid="review-'+name+'"]')!;
			const enter = ()=>host.querySelector(".study-review")!.dispatchEvent(Object.assign(new dom.window.Event("keydown",{bubbles:true}),{key:"Enter"}));
			await act(async()=>{button("option-A").click();enter();});
			assert.deepEqual(grades,[0]);
			assert.equal(button("origin-badge").textContent,"Retry");
			await act(async()=>{button("hint-btn").click();button("option-B").click();});
			assert.deepEqual(grades,[0,3]);
			assert.equal(button("origin-badge"),null);
			await rerender({...props,command:{id:1,text:"Next card."}});
			assert.equal(button("round-points").textContent,"+3 pts");
			assert.equal(button("accuracy").textContent,"0/1");
		});
	});

	test("spoken options respect a crossed-out hint and single-answer cardinality", async()=>{
		const grades:number[]=[];
		const props = {cards:[makeCard({id:"hint"})],records:{},onGrade:(_id:string,_record:ReviewRecord,points:number)=>grades.push(points)};
		await mountReview({...props,command:null},async({host,rerender})=>{
			let id = 0;
			const say = (text:string)=>rerender({...props,command:{id:++id,text}});
			await say("select B and C");
			await say("submit");
			await say("hint");
			const letter = host.querySelector('[data-option-state="eliminated"]')!.getAttribute("data-testid")!.slice(-1);
			for (const prefix of ["select ","submit answer ",""]) await say(prefix+letter);
			assert.deepEqual(grades,[]);
			assert.match(host.textContent!,/crossed out/);
			await say("B");
			assert.deepEqual(grades,[6]);
		});
	});

	test("letters take precedence over help and reveal while Enter belongs to focused buttons", async()=>{
		const grades:number[]=[];
		const card = makeCard({id:"letters",options:Array.from({length:18},(_,i)=>"Option "+i),correct:[7,17]});
		const props = {cards:[card],records:{},onGrade:(_id:string,_record:ReviewRecord,points:number)=>grades.push(points)};
		await mountReview({...props,command:null},async({host,rerender})=>{
			const press = (key:string)=>host.querySelector('[data-testid="review-option-R"]')!.dispatchEvent(
				Object.assign(new dom.window.Event("keydown",{bubbles:true,cancelable:true}),{key}));
			await act(async()=>{press("h");press("Enter");press("r");});
			assert.deepEqual(grades,[]);
			assert.equal(host.querySelectorAll('[data-option-state="selected"]').length,2);
			await rerender({...props,command:{id:1,text:"Submit."}});
			assert.deepEqual(grades,[10]);
		});
	});

	test("a summary refreshes when the next scheduled card comes due",async t=>{
		t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
		const props = {cards:[makeCard({id:"timer"})],records:{},onGrade:()=>{}};
		await mountReview({...props,command:null},async({host,rerender})=>{
			for (const [id,text] of ["B","next card"].entries()) await rerender({...props,command:{id,text}});
			assert.match(host.textContent!,/Next due in 12h/);
			await act(async()=>t.mock.timers.tick(DAY_MS/2));
			assert.match(host.textContent!,/Next round \(1 due\)/);
			assert.ok(host.querySelector('[data-phase="summary"]'));
		});
	});

	test("a hint interrupts clean first-try streaks and bonuses", async () => {
		const cards = ["a","b","c","d"].map(id => makeCard({ id }));
		const points: number[] = [];
		const props = { cards, records: {}, onGrade: (_id:string, _record:ReviewRecord, value:number) => points.push(value) };
		await mountReview({...props,command:null}, async ({host,rerender}) => {
			for (const [id,text] of ["B","next card","B","next card","hint","B","next card","B"].entries()) {
				await rerender({...props,command:{id,text}});
			}
			assert.deepEqual(points,[10,10,6,10]);
			assert.equal(host.querySelector('[data-testid="review-streak"]'),null);
			assert.doesNotMatch(host.textContent!,/3x clean streak/);
		});
	});

	test("generated answers are a preview until accepted and a disputed card can be skipped without grading", async () => {
		const cards = ["a","b","c"].map(id => makeCard({id,attemptedAt:0,modelGenerated:true}));
		const grades: string[] = [];
		const props = { cards, records:{}, onGrade:(id:string)=>grades.push(id) };
		await mountReview({...props,command:null}, async ({host,rerender}) => {
			const speak = (id:number,text:string) => rerender({...props,command:{id,text}});
			await speak(1,"A");
			assert.match(host.querySelector('[data-testid="review-feedback"]')!.textContent!,/model.*B/i);
			assert.doesNotMatch(host.textContent!,/not quite|correct|clean recall/i);
			assert.deepEqual(grades,[]);
			await speak(2,"Skip card.");
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"),"b");
			await act(async()=>host.querySelector<HTMLButtonElement>('[data-testid="review-skip-btn"]')!.click());
			assert.deepEqual(grades,[]);
			await speak(3,"B");
			assert.match(host.textContent!,/matches the model/i);
			assert.doesNotMatch(host.textContent!,/correct|clean recall/i);
			assert.deepEqual(grades,[]);
			await speak(4,"Next card");
			assert.deepEqual(grades,["c"]);
			assert.equal(host.querySelector('[data-testid="review-accuracy"]')?.textContent,"1/1");
			assert.match(host.textContent!,/2 skipped/i);
			assert.match(host.textContent!,/model/i);
		});
	});

	test("one decision per preview even with duplicate input before React updates", async () => {
		const cards = ["a","b","c","d"].map(id => makeCard({id,attemptedAt:0,modelGenerated:true}));
		const grades: string[] = [];
		const props = { cards, records:{}, onGrade:(id:string)=>grades.push(id) };
		await mountReview({...props, command:null}, async ({host,rerender}) => {
			let id = 0;
			const speak = (text:string) => rerender({...props,command:{id:++id,text}});
			const next = () => host.querySelector<HTMLButtonElement>('[data-testid="review-next-btn"]')!;
			await speak("B");
			for (const text of ["check","done","submit answer"]) await speak(text);
			assert.deepEqual(grades,[]);
			await act(async () => {
				const button = next();
				button.click();
				button.click();
			});
			assert.deepEqual(grades,["a"]);
			await speak("B");
			await act(async () => {
				const button = next();
				host.querySelector<HTMLButtonElement>('[data-testid="review-skip-btn"]')!.click();
				button.click();
			});
			assert.deepEqual(grades,["a"]);
			await speak("B");
			await speak("Save and continue.");
			await speak("B");
			await speak("Save and finish.");
			assert.deepEqual(grades,["a","c","d"]);
		});
	});

	test("a mounted round becomes available at the deadline without reopening", async t => {
		const now = Date.now();
		t.mock.timers.enable({apis:["Date","setTimeout"],now});
		const cards = [makeCard({id:"one"})];
		const records = {one:{due:now+1000, interval:DAY_MS, attempts:1, streak:1, last:now-DAY_MS+1000}};
		await mountReview({cards,records,command:null,onGrade:()=>{}},async ({host})=>{
			assert.ok(host.querySelector('[data-phase="caught-up"]'));
			await act(async () => t.mock.timers.tick(1000));
			assert.ok(host.querySelector('[data-phase="active"]'));
		});
	});

	test("an early practice recap shows the actual deadline and earns no extra points", async t => {
		const now = Date.now();
		t.mock.timers.enable({apis:["Date","setTimeout"],now});
		const cards = [makeCard({id:"one",correct:[1]})];
		const records = {one:{due:now+1000, interval:DAY_MS, attempts:1, streak:1, last:now-DAY_MS+1000}};
		const props = {cards,records,onGrade:()=>{}};
		await mountReview({...props,command:null}, async ({host,rerender}) => {
			for (const [i,text] of ["Next round.", "B", "Next card."].entries()) {
				await rerender({...props,command:{id:i+1,text}});
			}
			assert.match(host.textContent!,/Early practice complete/);
			assert.equal(host.querySelector('[data-testid="review-round-points"]')?.textContent,"+0 pts");
			assert.match(host.querySelector(".study-review-recap-meta")!.textContent!,/in <1m/);
			await act(async () => t.mock.timers.tick(1000));
			assert.match(host.querySelector(".study-review-recap-meta")!.textContent!,/Due now/);
			assert.match(host.textContent!,/Next round \(1 due\)/);
		});
	});

	test("saved lesson cards still grade immediately and cannot be silently skipped", async () => {
		const cards = [makeCard({id:"lesson"})];
		const grades: string[] = [];
		const props = { cards, records:{}, onGrade:(id:string)=>grades.push(id) };
		await mountReview({...props,command:null}, async ({host,rerender}) => {
			await rerender({...props,command:{id:1,text:"Skip card."}});
			assert.equal(host.querySelector('[data-testid="review-skip-btn"]'),null);
			assert.deepEqual(grades,[]);
			await rerender({...props,command:{id:2,text:"B"}});
			assert.deepEqual(grades,["lesson"]);
		});
	});

	test("prioritizes high-confidence past miss first, renders KaTeX math, hides answer/explanation until graded, and grades via voice commands", async () => {
		const lowCard = makeCard({
			id: "low",
			lesson: "Limits",
			question: "What is $\\lim_{x\\to 0} \\frac{\\sin x}{x}$?",
			options: ["0", "1", "2", "$\\infty$"],
			correct: [1],
			explanation: "Standard trig limit equals 1.",
			confidence: 0.3,
			correctBefore: false,
		});
		const highCard = makeCard({
			id: "high",
			lesson: "Derivatives",
			question: "Find $\\frac{d}{dx}(x^3)$.",
			options: ["$x^2$", "$2x^2$", "$3x^2$", "$3x$"],
			correct: [2],
			explanation: "UNIQUE_EXPLANATION_FOR_HIGH_CARD: power rule yields $3x^2$.",
			confidence: 0.9,
			correctBefore: false,
		});

		const grades: Array<{ id: string; record: ReviewRecord; points: number }> = [];
		let liveRecords: Record<string, ReviewRecord> = {};
		const onGrade = (id: string, record: ReviewRecord, points: number) => {
			grades.push({ id, record, points });
			liveRecords = { ...liveRecords, [id]: record };
		};

		const cards = [lowCard, highCard];
		await mountReview({ cards, records: liveRecords, onGrade, command: null }, async ({ host, rerender }) => {
			// High-confidence past miss must appear first.
			const cardEl = host.querySelector('[data-testid="review-card"]');
			assert.equal(cardEl?.getAttribute("data-card-id"), "high");
			assert.match(host.querySelector('[data-testid="review-origin-badge"]')?.textContent ?? "", /90%/);

			// Formatted math rendered via PathText -> KaTeX.
			assert.ok(host.querySelector(".katex"), "expected KaTeX rendered math");

			// Strictly NO answer or explanation exposure before grading.
			assert.equal(host.querySelector('[data-testid="review-explanation"]'), null);
			assert.equal(host.querySelector('[data-testid="review-feedback"]'), null);
			assert.ok(!(host.textContent ?? "").includes("UNIQUE_EXPLANATION_FOR_HIGH_CARD"));
			for (const letter of ["A", "B", "C", "D"]) {
				assert.equal(
					host.querySelector(`[data-testid="review-option-${letter}"]`)?.getAttribute("data-option-state"),
					"idle",
				);
			}

			// Voice "next card" before grading must not skip or expose answer.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 1, text: "next card" } });
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "high");
			assert.equal(host.querySelector('[data-testid="review-explanation"]'), null);
			assert.match(host.querySelector('[data-testid="review-notice"]')?.textContent ?? "", /Answer this card first/i);

			// Voice "hint" eliminates one wrong option (never C) and still hides explanation.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 2, text: "hint" } });
			assert.equal(host.querySelector('[data-testid="review-option-C"]')?.getAttribute("data-option-state"), "idle");
			assert.ok(host.querySelector('[data-option-state="eliminated"]'), "expected one distractor ruled out");
			assert.equal(host.querySelector('[data-testid="review-explanation"]'), null);

			// Voice "C" grades immediately (zero-click) and calls onGrade once.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 3, text: "C" } });
			assert.equal(grades.length, 1);
			assert.equal(grades[0]!.id, "high");
			assert.equal(grades[0]!.points, 6); // hint-assisted honest score

			// Rerendering with updated parent records & same command id does NOT clobber feedback or double-grade.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 3, text: "C" } });
			assert.equal(grades.length, 1);
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "high");
			assert.ok((host.querySelector('[data-testid="review-explanation"]')?.textContent ?? "").includes("UNIQUE_EXPLANATION_FOR_HIGH_CARD"));

			// Voice "next card" advances to the second card, and "answer B" grades it.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 4, text: "next card" } });
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "low");

			await rerender({ cards, records: liveRecords, onGrade, command: { id: 5, text: "answer B" } });
			assert.equal(grades.length, 2);
			assert.equal(grades[1]!.id, "low");
			assert.equal(grades[1]!.points, 10);
		});
	});

	test("newly generated cards (attemptedAt 0) show New and never display past performance", async () => {
		const freshCard = makeCard({
			id: "fresh",
			lesson: "Integrals",
			attemptedAt: 0,
			correctBefore: false,
			confidence: 0.95,
			selected: [0],
		});
		const grades: Array<{ id: string; points: number }> = [];
		const onGrade = (id: string, _rec: ReviewRecord, points: number) => {
			grades.push({ id, points });
		};

		await mountReview({ cards: [freshCard], records: {}, onGrade, command: null }, async ({ host, rerender }) => {
			const badge = host.querySelector('[data-testid="review-origin-badge"]')?.textContent ?? "";
			assert.equal(badge, "New");
			assert.ok(!(host.textContent ?? "").includes("Missed"));
			assert.ok(!(host.textContent ?? "").includes("95%"));

			await rerender({ cards: [freshCard], records: {}, onGrade, command: { id: 1, text: "submit answer B" } });
			assert.equal(grades.length, 1);
			assert.equal(grades[0]!.points, 10);
			assert.ok(!(host.textContent ?? "").includes("Previously missed"));
		});
	});

	test("supports multi-select voice answers, honest partial miss feedback, show answer, in-round retry, and honest round summary", async () => {
		const multiCard = makeCard({
			id: "m1",
			lesson: "Prime Numbers",
			question: "Select all prime numbers.",
			options: ["2", "4", "5", "9"],
			correct: [0, 2],
			explanation: "2 and 5 are prime; 4 and 9 are composite.",
			attemptedAt: 0,
		});
		const singleCard = makeCard({
			id: "s1",
			lesson: "Algebra",
			question: "Solve $2x = 10$.",
			options: ["3", "4", "5", "6"],
			correct: [2],
			explanation: "Divide both sides by 2 to get $x = 5$.",
			attemptedAt: 0,
		});

		const grades: Array<{ id: string; record: ReviewRecord; points: number }> = [];
		let liveRecords: Record<string, ReviewRecord> = {};
		const onGrade = (id: string, record: ReviewRecord, points: number) => {
			grades.push({ id, record, points });
			liveRecords = { ...liveRecords, [id]: record };
		};
		const cards = [multiCard, singleCard];

		await mountReview({ cards, records: liveRecords, onGrade, command: null }, async ({ host, rerender }) => {
			// Card 1 (multi): stage A, then submit -> partial miss (0 pts), queued for retry.
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "m1");
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 1, text: "A" } });
			assert.equal(grades.length, 0, "single spoken option on multi-select should stage, not grade prematurely");
			assert.equal(host.querySelector('[data-testid="review-option-A"]')?.getAttribute("data-option-state"), "selected");

			await rerender({ cards, records: liveRecords, onGrade, command: { id: 2, text: "submit" } });
			assert.equal(grades.length, 1);
			assert.equal(grades[0]!.points, 0);
			assert.equal(grades[0]!.record.streak, 0);
			assert.match(host.querySelector('[data-testid="review-feedback"]')?.textContent ?? "", /Partially right.*missed C/i);

			// Advance to card 2 (single): use "show answer" -> 0 pts, reveals answer & explanation, queues retry.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 3, text: "next card" } });
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "s1");

			await rerender({ cards, records: liveRecords, onGrade, command: { id: 4, text: "show answer" } });
			assert.equal(grades.length, 2);
			assert.equal(grades[1]!.id, "s1");
			assert.equal(grades[1]!.points, 0);
			assert.equal(host.querySelector('[data-testid="review-option-C"]')?.getAttribute("data-option-state"), "correct-missed");
			assert.ok(host.querySelector('[data-testid="review-explanation"]'));

			// Advance -> retry of m1 comes back! Answer with multi-option "submit answer A and C".
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 5, text: "next card" } });
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "m1");
			assert.equal(host.querySelector('[data-testid="review-origin-badge"]')?.textContent, "Retry");

			await rerender({ cards, records: liveRecords, onGrade, command: { id: 6, text: "submit answer A and C" } });
			assert.equal(grades.length, 3);
			assert.equal(grades[2]!.points, 5); // honest retry recovery credit

			// Advance -> retry of s1 comes back! Answer with "C".
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 7, text: "next card" } });
			assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "s1");

			await rerender({ cards, records: liveRecords, onGrade, command: { id: 8, text: "C" } });
			assert.equal(grades.length, 4);
			assert.equal(grades[3]!.points, 5);

			// Advance -> round summary shows honest 0/2 first-try accuracy and 10 pts total.
			await rerender({ cards, records: liveRecords, onGrade, command: { id: 9, text: "next card" } });
			assert.equal(host.querySelector('[data-testid="study-review"]')?.getAttribute("data-phase"), "summary");
			assert.equal(host.querySelector('[data-testid="review-accuracy"]')?.textContent, "0/2");
			assert.equal(host.querySelector('[data-testid="review-round-points"]')?.textContent, "+10 pts");
		});
	});

	test("caps round length to short 5-card rounds and handles caught-up state", async () => {
		const manyCards = Array.from({ length: 7 }, (_, i) =>
			makeCard({ id: `c${i + 1}`, lesson: `Lesson ${i + 1}`, attemptedAt: 0 }),
		);
		await mountReview(
			{ cards: manyCards, records: {}, onGrade: () => {}, command: null },
			async ({ host }) => {
				assert.equal(host.querySelector('[data-testid="review-counter"]')?.textContent, "1/5");
			},
		);

		const futureRecords: Record<string, ReviewRecord> = Object.fromEntries(
			manyCards.map((c) => [c.id, { due: Date.now() + 2 * DAY_MS, interval: 2 * DAY_MS, attempts: 2, streak: 2, last: Date.now() }]),
		);
		await mountReview(
			{ cards: manyCards, records: futureRecords, onGrade: () => {}, command: null },
			async ({ host, rerender }) => {
				assert.equal(host.querySelector('[data-testid="study-review"]')?.getAttribute("data-phase"), "caught-up");
				const brandNew = makeCard({ id: "fresh-arrival", lesson: "Vectors", attemptedAt: 0 });
				await rerender({ cards: [...manyCards, brandNew], records: futureRecords, onGrade: () => {}, command: null });
				assert.equal(host.querySelector('[data-testid="study-review"]')?.getAttribute("data-phase"), "active");
				assert.equal(host.querySelector('[data-testid="review-card"]')?.getAttribute("data-card-id"), "fresh-arrival");
			},
		);
	});
});

test("an open map expires on time and on resume without changing spoken topic numbers", async t => {
	const now = Date.now();
	t.mock.timers.enable({apis:["Date","setTimeout"],now});
	const cards = ["a","b","c","d"].map((id,i) => makeCard({
		id, topicId:i<2?"new":"old", lesson:i<2?"New topic":"Old topic", question:id,
		attemptedAt:now-7*DAY_MS,correctBefore:true,selected:[1],
	}));
	const records: Record<string,ReviewRecord> = Object.fromEntries(cards.map(({id},i) => {
		const due=now+(i<2 ? 1000 : 2000);
		return [id,{attempts:2,streak:2,due,interval:3*DAY_MS,last:due-3*DAY_MS}];
	}));
	// Put the topic with the later deadline first. An expiring topic would
	// otherwise move ahead of it and commandeer its spoken number.
	records.c = {...records.c!,streak:1};
	const host = document.createElement("div");
	const root = createRoot(host);
	const rows = () => Array.from(host.querySelectorAll(".lmap-topic"),row=>row.textContent);
	try {
		await act(async()=>root.render(<LearningMap cards={cards} records={records} onGrade={()=>{}}
			command={null} unavailable={false} onRefresh={()=>{}} onLeave={()=>{}}/>));
		assert.match(rows()[0]!,/1Old topic.*Reviewed/);
		assert.match(rows()[1]!,/2New topic.*Repeated/);
		await act(async()=>t.mock.timers.tick(1000));
		assert.match(rows()[1]!,/2New topic.*Reviewed.*2 ready/);
		t.mock.timers.setTime(now+3000);
		await act(async()=>{window.dispatchEvent(new window.Event("pageshow"));});
		assert.match(rows()[0]!,/1Old topic.*2 ready/);
	} finally {
		await act(async()=>root.unmount());
		t.mock.timers.reset();
	}
});

test("skipping a preview does not record a grade or turn the revealed key into clean recall", async () => {
	const cards = ["a","b","c"].map(id=>makeCard({id,attemptedAt:0,modelGenerated:true}));
	const points:number[] = [];
	const props = {cards,records:{},onGrade:(_id:string,_record:ReviewRecord,n:number)=>points.push(n)};
	await mountReview({...props,command:null},async({host,rerender})=>{
		let id=0;
		const say = (text:string) => rerender({...props,command:{id:++id,text}});
		for(const card of cards) {
			await say("Show answer.");
			await say("Skip card.");
			assert.equal(points.length,0,card.id);
		}
		await say("Next round.");
		for(let i=0;i<3;i++) {
			await say("B.");
			await say("Next card.");
		}
		assert.deepEqual(points,[0,0,0]);
		assert.doesNotMatch(host.textContent!,/3x clean streak|Best streak 3/);
	});
});

test("a hint cannot be reset by 'next round' and an uncertain number is not a letter", async()=>{
	const points:number[]=[];
	const props = {cards:[makeCard({id:"numeric",question:"2+2?",options:["4","5","6","7"],correct:[0]})],
		records:{},onGrade:(_id:string,_record:ReviewRecord,n:number)=>points.push(n)};
	await mountReview({...props,command:null},async({host,rerender})=>{
		let id=0;
		const say = (text:string) => rerender({...props,command:{id:++id,text}});
		for(const words of ["The answer is 4.", "Submit answer four.", "A?", "Hint.", "Next round."]) {
			await say(words);
			assert.deepEqual(points,[],words);
		}
		await say("A.");
		assert.deepEqual(points,[6]);
		assert.doesNotMatch(host.textContent!,/clean recall/i);
	});
});

test("a numeric list cannot silently grade other values in review",async()=>{
	const points:number[]=[];
	const props = {cards:[makeCard({id:"numeric-list",question:"Which two are odd or greater than 5?",
		options:["4","5","2","6"],correct:[1,3],explanation:"5 is odd and 6 exceeds 5."})],
		records:{},onGrade:(_id:string,_record:ReviewRecord,n:number)=>points.push(n)};
	await mountReview({...props,command:null},async({host,rerender})=>{
		let id=0;
		const say = (text:string) => rerender({...props,command:{id:++id,text}});
		for (const text of ["Submit answer 4 and 2.", "Answer A and 2.", "Select four.", "Go with 4."]) {
			await say(text);
			assert.deepEqual(points,[],text);
			assert.match(host.textContent!,/could be a value or an option number/);
		}
		await say("Submit options four and two.");
		assert.equal(points.length,1);
		assert.ok(points[0]!>0);
	});
});

test("a miss becoming due refreshes the suggested challenge without changing its spoken number",async t=>{
	const now=Date.now();
	t.mock.timers.enable({apis:["Date","setTimeout"],now});
	const cards=[makeCard({id:"early",lesson:"First",confidence:1}),makeCard({id:"soon",lesson:"Second",confidence:0.1})];
	const records = Object.fromEntries(cards.map(({id},i)=>[id,{attempts:1,streak:0,last:now-500_000,due:now+(i ? 1000:2000),interval:600_000}]));
	const host=document.createElement("div");
	const root=createRoot(host);
	try {
		await act(async()=>root.render(<LearningMap cards={cards} records={records} command={null}
			onGrade={()=>{}} unavailable={false} onRefresh={()=>{}} onLeave={()=>{}}/>));
		assert.match(host.querySelector(".lmap-pick")!.textContent!,/1First/);
		await act(async()=>t.mock.timers.tick(1000));
		assert.match(host.querySelector(".lmap-pick")!.textContent!,/challenge topic 2.*2Second.*1 ready/);
	} finally {
		await act(async()=>root.unmount());
		t.mock.timers.reset();
	}
});

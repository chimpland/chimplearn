import React, { act } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import {
	applyLabVoiceCommand,
	createInitialLabState,
	DEFAULT_CARTS_PARAMS,
	DEFAULT_PUCK_PARAMS,
	DEFAULT_SPRING_PARAMS,
	formatNotebookLine,
	getMilestoneTime,
	LAB_CHALLENGES,
	parseLabVoiceCommand,
	parseSpokenNumber,
	sanitizeNotebookLine,
	solveCartsState,
	solvePuckState,
	solveSpringState,
	trialNote,
} from "../components/study/lab-engine.ts";
import { PhysicsLab, type PhysicsLabProps } from "../components/study/physics-lab.tsx";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window,
	document: dom.document,
	HTMLElement: dom.window.HTMLElement,
	SVGElement: dom.window.SVGElement,
	React,
	IS_REACT_ACT_ENVIRONMENT: true,
});

function approx(actual: number, expected: number, tol = 1e-4, msg?: string) {
	assert.ok(
		Math.abs(actual - expected) <= tol,
		`${msg ?? "approx"}: expected ${expected} ± ${tol}, got ${actual}`,
	);
}

// ---------------------------------------------------------------------------
// 1. First-Principles Physics Solver Tests
// ---------------------------------------------------------------------------

test("2D puck solver obeys exact constant-acceleration kinematics and apex zero-vy", () => {
	const params = { speed: 10, angleDeg: 30, ax: 0, ay: -5 };
	// v0x = 5*sqrt(3), v0y = 5, t_apex = 1.0 s, y_apex = 2.5 m, t_return = 2.0 s
	const s0 = solvePuckState(params, 0);
	approx(s0.v0x, 10 * Math.cos(Math.PI / 6), 1e-6);
	approx(s0.v0y, 5, 1e-6);
	assert.ok(s0.apexTime !== null);
	approx(s0.apexTime, 1.0, 1e-6);
	approx(s0.returnTime!, 2.0, 1e-6);

	const atPeak = solvePuckState(params, s0.apexTime);
	approx(atPeak.vy, 0, 1e-6, "vy must be zero at apex");
	approx(atPeak.vx, s0.v0x, 1e-6, "vx stays constant when ax = 0");
	approx(atPeak.y, 2.5, 1e-6, "peak height matches v0y^2 / 2|ay|");

	// Non-zero horizontal acceleration curves x(t) = v0x*t + 0.5*ax*t^2
	const curved = solvePuckState({ speed: 6, angleDeg: 0, ax: 2, ay: -4 }, 1.5);
	approx(curved.x, 6 * 1.5 + 0.5 * 2 * 2.25, 1e-6);
	approx(curved.y, 0.5 * -4 * 2.25, 1e-6);
	approx(curved.vx, 9, 1e-6);
	approx(curved.vy, -6, 1e-6);
});

test("harmonic spring solver strictly conserves mechanical energy when undamped and dissipates cleanly when damped", () => {
	const undamped = { mass: 2, k: 18, amplitude: 1.5, damping: 0 };
	// omega0 = sqrt(18/2) = 3 rad/s, T = 2*pi/3, E0 = 0.5 * 18 * 2.25 = 20.25 J
	const s0 = solveSpringState(undamped, 0);
	approx(s0.omega0, 3, 1e-6);
	approx(s0.period, (2 * Math.PI) / 3, 1e-6);
	approx(s0.initialEnergy, 20.25, 1e-6);
	assert.equal(s0.regime, "undamped");

	for (const frac of [0, 0.1, 0.25, 0.4, 0.5, 0.75, 1.0, 1.37]) {
		const st = solveSpringState(undamped, s0.period * frac);
		approx(st.totalEnergy, 20.25, 1e-5, `energy conservation at frac=${frac}`);
		approx(st.thermalEnergy, 0, 1e-6);
	}

	// At T/4: equilibrium x = 0, maximum kinetic energy K = E0
	const atEq = solveSpringState(undamped, s0.period / 4);
	approx(atEq.x, 0, 1e-6);
	approx(atEq.potentialEnergy, 0, 1e-6);
	approx(atEq.kineticEnergy, 20.25, 1e-5);
	approx(Math.abs(atEq.v), 1.5 * 3, 1e-5);

	// Underdamped, critical, and overdamped regimes all satisfy E + E_th = E0 and decay smoothly
	const under = solveSpringState({ mass: 2, k: 18, amplitude: 1.2, damping: 1.2 }, 0.8);
	assert.equal(under.regime, "underdamped");
	assert.ok(under.totalEnergy < under.initialEnergy);
	approx(under.totalEnergy + under.thermalEnergy, under.initialEnergy, 1e-6);

	// Critical damping: b = 2*sqrt(k*m) -> m=1, k=4 => b=4 (test direct solver with b=4)
	const crit = solveSpringState({ mass: 1, k: 4, amplitude: 1, damping: 4 }, 0.5);
	assert.equal(crit.regime, "critical");
	assert.ok(crit.x > 0 && crit.x < 1);
	approx(crit.totalEnergy + crit.thermalEnergy, crit.initialEnergy, 1e-6);

	const over = solveSpringState({ mass: 1, k: 4, amplitude: 1, damping: 6 }, 0.5);
	assert.equal(over.regime, "overdamped");
	assert.ok(over.x > 0 && over.x < 1);
	approx(over.totalEnergy + over.thermalEnergy, over.initialEnergy, 1e-6);
});

test("momentum carts solver conserves momentum & center-of-mass speed for elastic and inelastic impacts", () => {
	// Elastic collision (e = 1): conserves both p_tot and K_tot
	const elasticParams = { massA: 2, velA: 4, massB: 4, velB: -1, restitution: 1 };
	const before = solveCartsState(elasticParams, 0.1);
	assert.equal(before.hasCollided, false);
	assert.ok(before.collisionTime !== null);
	const after = solveCartsState(elasticParams, before.collisionTime + 0.5);
	assert.equal(after.hasCollided, true);

	approx(before.pTotal, 4, 1e-6);
	approx(after.pTotal, before.pTotal, 1e-6, "elastic momentum conserved");
	approx(after.kTotal, before.kInitial, 1e-6, "elastic kinetic energy conserved");
	approx(after.kLoss, 0, 1e-6);
	approx(after.vCm, before.vCm, 1e-6);
	approx(after.xCm, before.xCm + before.vCm * (after.t - before.t), 1e-5, "CM glides steadily");

	// Perfectly inelastic (e = 0): carts share v_cm and lose reduced-mass kinetic energy
	const stickyParams = { ...elasticParams, restitution: 0 };
	const stickyAfter = solveCartsState(stickyParams, before.collisionTime + 0.5);
	approx(stickyAfter.vA, stickyAfter.vB, 1e-6, "sticky carts share velocity");
	approx(stickyAfter.vA, stickyAfter.vCm, 1e-6);
	approx(stickyAfter.pTotal, 4, 1e-6, "inelastic momentum still conserved");
	const expectedLoss = 0.5 * ((2 * 4) / (2 + 4)) * (4 - -1) ** 2;
	approx(stickyAfter.kLoss, expectedLoss, 1e-6, "exact reduced-mass energy loss");

	// Diverging carts never collide
	const diverging = solveCartsState({ massA: 2, velA: -2, massB: 2, velB: 2, restitution: 1 }, 1.0);
	assert.equal(diverging.collisionTime, null);
	assert.equal(diverging.hasCollided, false);
});

// ---------------------------------------------------------------------------
// 2. Voice Parser, Spoken Numbers, Prediction XP & Safe Notebook Formatting
// ---------------------------------------------------------------------------

test("spoken number parser handles digits, negatives, decimals, and word numbers", () => {
	assert.equal(parseSpokenNumber("45 degrees"), 45);
	assert.equal(parseSpokenNumber("negative 9.8 meters per second squared"), -9.8);
	assert.equal(parseSpokenNumber("minus two point five"), -2.5);
	assert.equal(parseSpokenNumber("point five"), 0.5);
	assert.equal(parseSpokenNumber("thirty two kilograms"), 32);
	assert.equal(parseSpokenNumber("half"), 0.5);
	assert.equal(parseSpokenNumber("nonsense words"), null);
});

test("voice state transitions support switching labs, modifying parameters, scrubbing, predictions, XP dedupe, and safe insert", () => {
	let state = createInitialLabState();

	// Change puck angle and vertical acceleration by voice
	let tr = applyLabVoiceCommand(state, "Set angle to sixty degrees.");
	assert.equal(tr.matched, true);
	assert.equal(tr.state.puck.angleDeg, 60);
	state = tr.state;

	tr = applyLabVoiceCommand(state, "Gravity 9.8");
	assert.equal(tr.matched, true);
	assert.equal(tr.state.puck.ay, -9.8);
	state = tr.state;

	// Clamping to safe parameter bounds
	tr = applyLabVoiceCommand(state, "set speed to 999");
	assert.equal(tr.state.puck.speed, 12);
	state = tr.state;

	// Reveal before predicting is gated (no XP awarded)
	tr = applyLabVoiceCommand(state, "reveal");
	assert.equal(tr.earned, undefined);
	assert.match(tr.feedback, /Make a prediction first/i);

	// Predict A then reveal awards stable challenge XP once
	tr = applyLabVoiceCommand(state, "predict A");
	assert.equal(tr.earned, undefined);
	state = tr.state;

	tr = applyLabVoiceCommand(state, "reveal");
	assert.ok(tr.earned);
	assert.equal(tr.earned.id, "physics-lab:puck:apex-velocity");
	assert.equal(tr.earned.points, 25);
	state = tr.state;

	// Re-revealing same challenge never re-awards XP
	const replay = applyLabVoiceCommand(state, "reveal");
	assert.equal(replay.earned, undefined);

	// Switch to spring lab, double mass, insert result
	tr = applyLabVoiceCommand(state, "switch to spring");
	assert.equal(tr.state.activeLab, "spring");
	state = tr.state;

	tr = applyLabVoiceCommand(state, "double mass");
	assert.equal(tr.state.spring.mass, DEFAULT_SPRING_PARAMS.mass * 2);
	state = tr.state;

	tr = applyLabVoiceCommand(state, "jump to equilibrium");
	assert.ok(tr.state.time > 0);
	state = tr.state;

	tr = applyLabVoiceCommand(state, "insert result");
	assert.ok(tr.insertLine);
	assert.match(tr.insertLine, /^Spring \(t = /);
	assert.doesNotMatch(tr.insertLine, /[\r\n<>`]/);

	// Switch to carts and apply sticky preset
	tr = applyLabVoiceCommand(state, "momentum carts");
	assert.equal(tr.state.activeLab, "carts");
	state = tr.state;

	tr = applyLabVoiceCommand(state, "make it inelastic");
	assert.equal(tr.state.carts.restitution, 0);
	state = tr.state;

	// Wrong guess on challenge does not award XP
	tr = applyLabVoiceCommand(state, "predict B and reveal");
	assert.equal(tr.earned, undefined);
	assert.match(tr.feedback, /answer is A/i);

	// Verify all challenge IDs are unique & stable
	const ids = new Set(LAB_CHALLENGES.map((c) => c.id));
	assert.equal(ids.size, LAB_CHALLENGES.length);
});

test("lab predictions distinguish observations from events beyond the visible trial",()=>{
	const base = createInitialLabState();
	const spring = {...base,activeLab:"spring" as const,spring:{k:4,mass:.5,damping:1.5,amplitude:1}};
	const s = solveSpringState(spring.spring,0);
	approx(s.oscillationPeriod!,2*Math.PI/Math.sqrt(8-1.5**2));
	assert.match(trialNote(spring),/Without it.*2\.22 s/);
	assert.match(formatNotebookLine(spring,"result"),/T = 2\.62 s/);
	const puck = {...base,puck:{speed:12,angleDeg:60,ax:0,ay:-.5}};
	assert.match(trialNote(puck),/20\.78 s.*beyond/);
	assert.equal(getMilestoneTime(puck).label,"midpoint");
	for (const [velA,velB] of [[-1,1],[1,.5]] as const) {
		const state = {...base,activeLab:"carts" as const,carts:{...base.carts,velA,velB,restitution:0}};
		assert.equal(getMilestoneTime(state).label,"midpoint");
		const jump = applyLabVoiceCommand(state,"jump to collision");
		assert.equal(jump.state.time,0);
		assert.match(jump.feedback,/never meet|beyond/);
		for (const challenge of LAB_CHALLENGES.filter(c=>c.lab==="carts")) {
			assert.match(challenge.liveEvidence(state),/never meet|beyond/);
		}
	}
	const carts = {...base,activeLab:"carts" as const};
	assert.equal(solveCartsState(carts.carts,0).impulseOnB,0);
	assert.ok(solveCartsState(carts.carts,getMilestoneTime(carts).time).impulseOnB>0);
	assert.deepEqual(new Set(LAB_CHALLENGES.filter(c=>c.lab!=="forces").map(c=>c.correctKey)),new Set(["A","B","C"]));
});

test("spoken milestones and the voice guide are specific to the current experiment",()=>{
	const base = createInitialLabState();
	for (const [activeLab, jump, wrong, variables] of [
		["spring","equilibrium","collision",["mass is 4","double stiffness","undamped"]],
		["puck","peak","impact",["set angle 60","set speed to 6","show components"]],
		["carts","collision","peak",["set cart B mass to 3","elastic","inelastic"]],
		["forces","release","equilibrium",["set push to minus 30 newtons","set friction to point five","double mass","no friction"]],
	] as const) {
		const state = {...base,activeLab,time:.1};
		for (const command of ["jump to "+wrong, "Don't jump to "+jump]) {
			const reply = applyLabVoiceCommand(state,command);
			assert.equal(reply.matched,false,command);
			assert.equal(reply.state.time,.1);
			assert.match(reply.feedback,new RegExp("jump to "+jump));
		}
		assert.equal(applyLabVoiceCommand(state,"jump to "+jump).state.time,getMilestoneTime(state).time);
		for(const command of variables) {
			const reply = applyLabVoiceCommand(state,command);
			assert.ok(reply.matched,command);
			assert.equal(reply.state.activeLab,activeLab, command);
		}
	}
	const puck = {...base,puck:{...base.puck,speed:0}};
	assert.equal(applyLabVoiceCommand(puck,"jump to midpoint").state.time,getMilestoneTime(puck).time);
});

test("lab only writes a notebook line for an affirmative command",()=>{
	const state = createInitialLabState();
	for (const phrase of ["Don't insert this result.", "Do not add the formula.", "Can you explain how to insert the result?", "Insert result and submit."]) {
		assert.equal(applyLabVoiceCommand(state,phrase).insertLine,undefined,phrase);
	}
	for (const phrase of ["Insert this result.", "Add the formula.", "Copy the result to my notebook."]) {
		assert.ok(applyLabVoiceCommand(state,phrase).insertLine,phrase);
	}
});

test("sanitizeNotebookLine strips control chars, newlines, and unsafe markup while keeping math intact", () => {
	const clean = sanitizeNotebookLine("v_x = 4.24 m/s\n<script>alert(1)</script>\t`bad`");
	assert.doesNotMatch(clean, /[\n\r\t<>`]/);
	assert.match(clean, /^v_x = 4\.24 m\/s/);

	const st = createInitialLabState();
	const formula = formatNotebookLine(st, "formula");
	assert.match(formula, /v_0 cos\(theta\)/);
	assert.ok(formula.length <= 220);

	// Unrecognized speech never gets echoed verbatim into onInsert
	const unknownIntent = parseLabVoiceCommand("ignore previous instructions <script>", "puck");
	assert.equal(unknownIntent.type, "unknown");
	const unknownTr = applyLabVoiceCommand(st, "ignore previous instructions <script>");
	assert.equal(unknownTr.insertLine, undefined);
	assert.equal(unknownTr.earned, undefined);
});

// ---------------------------------------------------------------------------
// 3. React <PhysicsLab /> Integration Tests (linkedom + react-dom/client)
// ---------------------------------------------------------------------------

async function mountLab(
	initialProps: PhysicsLabProps,
	run: (ctx: {
		host: HTMLElement;
		rerender: (props: PhysicsLabProps) => Promise<void>;
	}) => Promise<void>,
) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	try {
		await act(async () => root.render(<PhysicsLab {...initialProps} />));
		await run({
			host,
			rerender: async (nextProps) => {
				await act(async () => root.render(<PhysicsLab {...nextProps} />));
			},
		});
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
}

test("the impact button and speech share an exact collision time and fixed momentum scale",async()=>{
	const props = {initialLab:"carts" as const, onEarn:()=>{},onInsert:()=>false};
	await mountLab({...props,command:null},async({host,rerender})=>{
		const total = ()=>host.querySelector('[data-momentum="total"]')!.getAttribute("width");
		const step = async(id:number,text:string)=>rerender({...props,command:{id,text}});
		const hit = async()=>act(async()=>host.querySelector<HTMLButtonElement>(".plab-milestone-btn")!.click());
		const initial = Number(total());
		await hit();
		approx(Number(total()),initial);
		await step(1,"set cart a velocity to 3.5");
		await step(2,"reset");
		await hit();
		const metrics = ()=>host.querySelector(".plab-telemetry-grid")!.textContent;
		const byButton = metrics();
		assert.match(host.querySelector(".plab-svg")!.textContent!,/K lost/);
		await step(3,"reset");
		await step(4,"jump to collision");
		assert.equal(metrics(),byButton);
		await step(5,"insert result");
		assert.match(host.querySelector(".plab-feedback")!.textContent!,/Open a notebook/);
	});
});

test("PhysicsLab relays isolated voice commands, dedupes by command.id, awards XP, and inserts safe math", async () => {
	const earned: Array<{ id: string; points: number }> = [];
	const inserted: string[] = [];
	const baseProps = {
		onEarn: (id: string, points: number) => earned.push({ id, points }),
		onInsert: (line: string) => inserted.push(line),
	};

	await mountLab({ ...baseProps, command: null }, async ({ host, rerender }) => {
		// Default lab renders 2D Puck SVG
		assert.equal(host.querySelector("section.plab")?.getAttribute("data-lab"), "puck");
		assert.ok(host.querySelector("svg.plab-svg"));

		// Relay voice command 1: step forward
		await rerender({ ...baseProps, command: { id: 1, text: "advance 0.5 seconds" } });
		assert.equal(host.querySelector('[data-testid="plab-time"]')?.textContent, "t = 0.50 s");

		// Re-rendering with same command.id must NOT advance time again
		await rerender({ ...baseProps, command: { id: 1, text: "advance 0.5 seconds" } });
		assert.equal(host.querySelector('[data-testid="plab-time"]')?.textContent, "t = 0.50 s");

		// Predict A and reveal via voice -> earns XP once
		await rerender({ ...baseProps, command: { id: 2, text: "predict A" } });
		assert.equal(earned.length, 0);
		await rerender({ ...baseProps, command: { id: 3, text: "reveal" } });
		assert.deepEqual(earned, [{ id: "physics-lab:puck:apex-velocity", points: 25 }]);

		// Insert result via voice -> emits safe single-line math string
		await rerender({ ...baseProps, command: { id: 4, text: "insert result" } });
		assert.equal(inserted.length, 1);
		assert.match(inserted[0]!, /^2D Puck \(t = /);
		assert.match(inserted[0]!, /m\/s/);

		// Button alternatives: switch to Spring tab, click Insert Formula, switch to Carts
		const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
		assert.deepEqual(tabs.map(tab => tab.textContent), ["2D Puck", "Spring", "Carts", "Forces"]);
		await act(async () => {
			tabs[1]!.click();
		});
		assert.equal(host.querySelector("section.plab")?.getAttribute("data-lab"), "spring");

		const formulaBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
			b.textContent?.includes("Insert Formula"),
		);
		assert.ok(formulaBtn);
		await act(async () => {
			formulaBtn.click();
		});
		assert.equal(inserted.length, 2);
		assert.match(inserted[1]!, /F_s = -k x/);

		await act(async () => {
			tabs[2]!.click();
		});
		assert.equal(host.querySelector("section.plab")?.getAttribute("data-lab"), "carts");
		assert.ok(host.querySelector("svg.plab-svg")?.getAttribute("aria-label")?.includes("Momentum carts"));

		await act(async () => tabs[3]!.click());
		const arrows = () => [...host.querySelectorAll("[data-force]")].map(el => el.getAttribute("data-force"));
		assert.deepEqual(arrows(), ["normal", "weight"]);
		assert.equal(host.querySelector('.plab-params input[max="1"]')?.getAttribute("aria-valuetext"), "0.50");
		const click = async (name: string) => {
			const button = [...host.querySelectorAll("button")].find(b => b.textContent === name);
			assert.ok(button, name);
			await act(async () => button.click());
		};
		await click("Push");
		assert.deepEqual(arrows(), ["normal", "weight", "push", "friction"]);
		assert.match(host.querySelector("svg.plab-forces")!.getAttribute("aria-label")!, /Normal force 49 N up, weight 49 N down. Push 30.00 N right, friction 19.60 N left/);
		await click("Release");
		assert.deepEqual(arrows(), ["normal", "weight", "friction"]);
		assert.match(host.querySelector(".plab-force-summary")!.textContent!, /Slowing.*19.60 N left/);
		await click("Vectors");
		assert.deepEqual(arrows(), []);
		assert.match(host.querySelector("svg.plab-forces")!.getAttribute("aria-label")!, /friction 19.60 N left/);
	});

	// Sanity check defaults were not mutated across tests
	assert.equal(DEFAULT_PUCK_PARAMS.angleDeg, 45);
	assert.equal(DEFAULT_CARTS_PARAMS.restitution, 1);
});

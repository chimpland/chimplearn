import assert from "node:assert/strict";
import { test } from "node:test";
import {
	DEFAULT_FORCE_PARAMS, FORCE_HORIZON, PUSH_START, RELEASE, solveForceState,
} from "../components/study/forces.ts";
import {
	applyLabVoiceCommand, createInitialLabState, getActiveChallenge, parseLabVoiceCommand,
} from "../components/study/lab-engine.ts";
import { studyDestination } from "../components/study/navigation.ts";

function close(actual: number, expected: number, tolerance = 1e-8) {
	assert.ok(Math.abs(actual - expected) < tolerance, [actual, expected].join(" ≠ "));
}

test("one second of pushing from rest, continuous release, then a finite stop without reversal", () => {
	const at = (time: number) => solveForceState(DEFAULT_FORCE_PARAMS, time);
	assert.equal(at(-1).t, 0);
	assert.equal(at(100).t, FORCE_HORIZON);
	assert.equal(at(PUSH_START - 0.01).applied, 0);
	const pushing = at(PUSH_START);
	close(pushing.normal, 49);
	close(pushing.staticLimit, 24.5);
	close(pushing.frictionX, -19.6);
	close(pushing.net, 10.4);
	close(pushing.acceleration, 2.08);
	const released = at(RELEASE);
	close(released.applied, 0);
	close(released.position, 1.04);
	close(released.velocity, 2.08);
	close(released.net, -19.6);
	close(released.acceleration, -3.92);
	close(at(RELEASE - 1e-10).velocity, released.velocity);
	close(at(RELEASE - 1e-10).position, released.position);
	const stop = RELEASE + 2.08 / 3.92;
	close(released.stopTime!, stop);
	for (const time of [released.stopTime!, stop + 0.001, FORCE_HORIZON]) {
		const s = at(time);
		close(s.position, 1.04 + 2.08 ** 2 / (2 * 3.92));
		assert.equal(s.velocity, 0);
		assert.equal(s.net, 0);
		assert.equal(s.frictionX, 0);
	}
});

test("static friction matches the push through the threshold, including signed decimal equality", () => {
	for (const push of [0, -10, 10, -34.3, 34.3]) {
		const params = { mass: 5, push, friction: 0.7 };
		const s = solveForceState(params, 1);
		assert.equal(s.sliding, false);
		close(s.frictionX, -push);
		close(s.net, 0);
		const released = solveForceState(params, RELEASE);
		close(released.frictionX, 0);
		close(released.position, 0);
		close(solveForceState(params, FORCE_HORIZON).position, 0);
	}
	const over = solveForceState({ mass: 5, push: -34.4, friction: 0.7 }, 1);
	assert.equal(over.sliding, true);
	close(over.frictionX, 27.44);
	assert.ok(over.net < 0);
});

test("force balance, work-energy and friction direction hold through push, coast and stop", () => {
	for (const mass of [1, 2.3, 5, 10]) {
		for (const push of [-60, -30, -0.1, 0, 0.1, 24.5, 30, 60]) {
			for (const friction of [0, 0.01, 0.37, 0.5, 1]) {
				const params = { mass, push, friction };
				const release = solveForceState(params, RELEASE);
				let lastDistance = 0;
				for (let i = 0; i <= 80; i++) {
					const s = solveForceState(params, i / 20);
					close(s.normal + s.weight, 0);
					close(s.applied + s.frictionX, mass * s.acceleration);
					assert.ok(s.frictionX * s.velocity <= 0);
					assert.ok(Math.abs(s.frictionX) <= s.staticLimit + 1e-9);
					assert.ok(s.velocity * push >= 0 && Math.abs(s.position) >= lastDistance - 1e-9);
					lastDistance = Math.abs(s.position);
					const pushWork = push * (s.t < RELEASE ? s.position : release.position);
					const heat = 0.8 * friction * mass * 9.8 * lastDistance;
					close(pushWork - heat, 0.5 * mass * s.velocity ** 2);
					if (!friction && s.t >= RELEASE) {
						close(s.velocity, push / mass);
						close(s.net, 0);
						assert.equal(s.stopTime, null);
					}
				}
			}
		}
	}
});

test("forces voice controls respect units and leave spring friction and mass unchanged", () => {
	assert.deepEqual(studyDestination("Physics lab. Forces.", null), { view: "lab", lab: "forces" });
	assert.deepEqual(studyDestination("Open the forces lab, show controls.", null),
		{ view: "lab", lab: "forces", section: ".plab-params" });
	assert.equal(studyDestination("Forces.", null), null);
	assert.deepEqual(studyDestination("Close the forces lab.", "lab"), { view: null });
	assert.equal(studyDestination("Forces lab. Submit answer C.", null), null);
	let state = createInitialLabState();
	const say = (text: string) => {
		const result = applyLabVoiceCommand(state, text);
		state = result.state;
		return result;
	};
	say("free-body diagram");
	say("set push to minus twenty-five newtons");
	say("set friction to point four");
	say("set mass to two kilograms");
	say("double mass");
	say("increase push by five newtons");
	assert.deepEqual(state.forces, { push: -20, mass: 4, friction: 0.4 });
	for (const wrong of ["set push to 5 kg", "set friction to 0.7 N", "set mass to 4 newtons", "set push to 12 and 20"]) {
		assert.equal(parseLabVoiceCommand(wrong, "forces").type, "unknown", wrong);
	}
	say("jump to push");
	assert.equal(state.time, PUSH_START);
	say("jump to release");
	assert.equal(state.time, RELEASE);
	const line = say("insert result").insertLine!;
	assert.match(line, /F_net,x = 12.54 N, a_x = 3.14 m\/s², v_x = -1.86 m\/s/);
	assert.ok(line.length <= 220 && !/[\r\n<>]/.test(line));
	assert.match(say("insert formula").insertLine!, /F_push \+ f_x = m a_x/);
	say("set friction to 2");
	say("set mass to zero");
	say("set force to -100 N");
	assert.deepEqual(state.forces, { push: -60, mass: 1, friction: 1 });
	say("reset lab");
	assert.deepEqual(state.forces, DEFAULT_FORCE_PARAMS);
	say("next lab");
	assert.equal(state.activeLab, "puck");
	say("spring");
	say("set friction to point six");
	assert.equal(state.spring.damping, 0.6);
	assert.equal(state.spring.mass, 2);
	assert.deepEqual(state.forces, DEFAULT_FORCE_PARAMS);
});

test("both predictions use the current setup, invalidate stale picks and retain earned badges", () => {
	let state = createInitialLabState();
	const say = (text: string) => {
		const result = applyLabVoiceCommand(state, text);
		state = result.state;
		return result;
	};
	say("forces");
	say("predict right");
	say("set push to 24.5 N");
	assert.equal(state.records[getActiveChallenge(state).id]?.selected, null);
	assert.equal(say("reveal").earned, undefined);
	assert.equal(say("predict zero and reveal").earned?.id, "physics-lab:forces:push");
	assert.equal(state.time, PUSH_START);
	say("next challenge");
	say("set push to minus thirty newtons");
	assert.equal(state.records["physics-lab:forces:push"]?.revealed, false);
	assert.equal(say("predict left and reveal").earned, undefined);
	assert.equal(state.time, RELEASE);
	assert.match(getActiveChallenge(state).liveEvidence(state), /moving left.*19.60 N right/);
	say("no friction");
	assert.equal(say("balanced and reveal").earned?.id, "physics-lab:forces:release");
	say("previous challenge");
	assert.equal(getActiveChallenge(state).correctKey, "A");
	assert.equal(say("predict left and reveal").earned, undefined);
	say("reset lab");
	assert.equal(say("predict right and reveal").earned, undefined);
	assert.equal(state.records["physics-lab:forces:push"]?.correct, true);
});

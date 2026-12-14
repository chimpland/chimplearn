import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToString} from "katex";
import {formatVoiceWork as work} from "../src/core/voice-math.ts";
import {motionAt} from "../src/core/voice-math/graph.ts";
import {markerTime} from "../components/study/navigation.ts";

function result(lines:string[], expected:string) {
	const sheet = work(lines);
	assert.equal(sheet.result,"$"+expected+"$",JSON.stringify(sheet));
	for (const step of sheet.steps) {
		for (const math of step.markdown.matchAll(/\$([^$]+)\$/g)) renderToString(math[1]!,{throwOnError:true});
	}
}
const motion = ["initial velocity is 5 m/s","final velocity is 25 m/s","time is 4 seconds"];
test("a question, a negation or a tentative measurement does not become evidence",()=>{
	for (const text of [
		"The car didn’t go from five to twenty-five meters per second in four seconds.",
		"Did the car go from five to twenty-five meters per second in four seconds?",
		"The car hasn't gone from five to twenty-five meters per second in four seconds.",
		"Maybe mass is two kilograms.", "Mass is 4 kilograms?", "I think mass is 4 kilograms.",
	]) {
		const sheet = work([text]);
		assert.deepEqual(sheet.variables,[],text);
		assert.equal(sheet.motion,undefined);
		assert.equal(sheet.steps[0]?.markdown,text);
	}
	result(["What is 5 times 32?"],"160");
	const pending = ["mass is two kilograms","acceleration is 3 m/s²","mass times acceleration equals."];
	for (const composing of [true,false]) {
		const sheet = work(pending,{composing});
		assert.equal(sheet.result,undefined);
		assert.ok(sheet.steps.at(-1)?.composing || sheet.steps.at(-1)?.warning);
	}
	assert.equal(work([...motion, "Compare speeds."]).steps.length,4);
});

test("formulas decline angular durations and partial physical dimensions",()=>{
	for (const value of ["three","30 degrees"]) {
		const lines = ["mass is two kilograms","acceleration is "+value];
		for (const tail of [[],["calculate force"],["force equals mass times acceleration"]]) {
			const sheet=work([...lines,...tail]);
			assert.equal(sheet.result,undefined,JSON.stringify(sheet));
			assert.ok(!sheet.variables.some(v=>v.id==="F"));
			if (tail.length) assert.match(sheet.steps.at(-1)?.warning ?? "",/unit/i);
		}
	}
	assert.equal(work([...motion.slice(0,2),"time is 30 degrees","calculate acceleration"]).result,undefined);
	result(["m=2","a=3","calculate force"],"6");
	result(["mass is 2 kg","acceleration is 3 m/s²","calculate force"],"6\\,\\text{N}");
});

test("SI prefix case and the name of the requested quantity matter",()=>{
	result(["energy is 2 mJ","time is 4 seconds","calculate power"],"0.0005\\,\\text{W}");
	result(["voltage is 1 MV","current is 1 ampere","calculate power"],"1000000\\,\\text{W}");
	result(["voltage is 1 mV","current is 1 ampere","calculate power"],"0.001\\,\\text{W}");
	for (const lines of [
		["work is 100 joules","time is 2 seconds","calculate pressure"],
		["force is 10 newtons","area is 2 square meters","calculate power"],
		["frequency is 2 hertz","calculate temperature"],
		["current is 2 amperes","resistance is 3 ohms","calculate volume"],
		["voltage is 3 volts","calculate volume"],
		["voltage is 12","calculate volume"],
		["temperature is 12","calculate period"],
		["mass is 2 seconds","calculate mass"],
	]) {
		const sheet=work(lines);
		assert.equal(sheet.result, undefined, JSON.stringify(sheet));
		assert.ok(sheet.steps.at(-1)?.warning);
	}
	result(["force is 10 newtons","area is 2 square meters","calculate pressure"],"5\\,\\text{Pa}");
});

test("elapsed time and signed kinematics agree with the motion plot",()=>{
	const timed = ["time is 10 s", "delta T is 2 s", "initial velocity is 1 m/s", "final velocity is 9 m/s", "calculate acceleration"];
	result(timed,"4\\,\\text{m/s}^2");
	assert.deepEqual(work(timed).motion,{initial:1,acceleration:4,duration:2});
	const updated = ["initial velocity is 1 m/s","v naught is 2 m/s","time is 3 s","acceleration is 2 m/s²","calculate final velocity"];
	result(updated,"8\\,\\text{m/s}");
	assert.deepEqual(work(updated).motion,{initial:2,acceleration:2,duration:3});
	result(["velocity is -6 m/s","time is 2 seconds","calculate distance"],"12\\,\\text{m}");
	result(["velocity is -6 m/s","time is 2 seconds","calculate displacement"],"-12\\,\\text{m}");
	for(const line of ["acceleration is -2 m/s²","final velocity is -5 m/s"]) {
		const values = [motion[0]!,line,"time is 5 seconds"];
		result([...values,"calculate distance"],"12.5\\,\\text{m}");
		result([...values,"calculate displacement"],"0\\,\\text{m}");
	}
	result(["initial velocity is 0 m/s","acceleration is -2 m/s²","displacement is -4 m","calculate final velocity"],"-4\\,\\text{m/s}");
	const ambiguous = [motion[0]!,"acceleration is -2 m/s²","displacement is 4 m"];
	assert.equal(work([...ambiguous,"calculate final velocity"]).result,undefined);
	result([...ambiguous,"calculate final speed"],"3\\,\\text{m/s}");
});

test("a stop at the graph endpoint is exactly zero, and partial-second commands select the right sample",()=>{
	const graph = work(["initial velocity is 7 m/s","final velocity is 0 m/s","time is 25 s"]).motion;
	assert.ok(graph && !("warning" in graph));
	assert.equal(motionAt(graph,25).velocity,0);
	assert.ok(motionAt(graph,24.99999).velocity>0);
	assert.equal(markerTime("at half a second"),0.5);
	assert.equal(motionAt({initial:10,acceleration:-4,duration:5},markerTime("at half a second")!).displacement,4.5);
	for (const [left,right,acceleration] of [["thirty-six","Kilometers per hour.",1],["twenty","Five meters per second.",4]] as const) {
		const sheet=work([motion[0]!,"Final velocity is "+left+".",right,"Time is 5 seconds."]);
		assert.deepEqual(sheet.motion,{initial:5,acceleration,duration:5});
	}
});

test("rearrangements do not publish extraneous or ambiguous roots",()=>{
	for(const lines of [["x squared equals 9"],["y equals square root of x","y equals negative two","calculate x"],
		["y equals x over zero","y equals five","calculate x"]]) {
		const sheet=work(lines);
		assert.equal(sheet.result,undefined,JSON.stringify(sheet));
		assert.ok(!sheet.variables.some(v=>v.id==="x"));
		assert.ok(sheet.steps.some(step=>step.warning));
	}
	result(["y equals square root of x","y equals three","calculate x"],"9");
});

test("flag a numeric mismatch locally without rewriting the learner's equation or rounding",()=>{
	const line=work(["2 plus 2 equals 5"]).steps[0]!;
	assert.equal(line.markdown,"$2 + 2 = 5$");
	assert.match(line.warning ?? "", /two sides differ/i);
	assert.match(work(["5 meters equals 2 seconds"]).steps[0]?.warning ?? "", /units/i);
	assert.match(work(["1 divided by 0 equals 0"]).steps[0]?.warning ?? "", /zero/i);
	for(const text of ["2+2=4","0.1 + 0.2 = 0.3","3 divided by 7 equals 0.429","50 cm = 0.5 m","a + b = 7"]) {
		assert.equal(work([text]).steps[0]?.warning,undefined,text);
	}
});

test("edits invalidate dependent calculations and stale values, including previous-result references",()=>{
	const chain=["mass is 2 kg","force is 4 N","calculate acceleration","initial velocity is 5 m/s","time is 5 seconds","calculate final velocity",
		"force is 10 N","calculate acceleration","calculate final velocity"];
	result(chain,"30\\,\\text{m/s}");
	for (const lines of [["5 times 32","12 divided by zero","x equals this","calculate x"],
		["5 times 32","distance is 10 m","time is 0 seconds","calculate velocity","velocity equals this"]]) {
		const sheet=work(lines);
		assert.ok(!sheet.variables.some(v=>["x","v"].includes(v.id)));
		assert.equal(sheet.result,undefined);
		assert.ok(sheet.steps.some(step=>step.warning));
	}
	const redefined = work(["Velocity at one equals thirty meters per second.","V of t equals t squared minus four.","What is v of one?"]);
	assert.ok(!redefined.variables.some(v=>v.id==="v(1)"));
	assert.equal(redefined.result,"$-3$");
	for (const bad of ["time equals 1 over 0","time equals"]) {
		const sheet = work([...motion,bad]);
		assert.ok(!sheet.variables.some(v=>v.id==="t"));
		assert.ok(!sheet.motion || "warning" in sheet.motion);
	}
});

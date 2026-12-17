import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageResponse } from "../components/ai-elements/message.tsx";
import { motionTrack, parseExample } from "../components/study/example-model.ts";
import { hideTutorVisuals, InTeachingPassage, TutorVisualsHidden } from "../components/study/teaching-visuals.ts";
import { composeInstructions } from "../src/agent/teacher-agent.ts";
import { composeSideChatInstructions } from "../src/agent/side-chat.ts";
import { questionNeedsReveal } from "../src/core/question-core.ts";
import { motionAt } from "../src/core/voice-math/graph.ts";

Object.assign(globalThis, { React });

const motion = '{"kind":"motion","initial":6,"acceleration":-2,"duration":6}';
const example = (source: string) => "\n\n```chimp-figure\n" + source + "\n```";

test("the prompts give worked examples to the teacher and protect independent attempts in every role", () => {
	const teacher = composeInstructions("teacher");
	const practice = composeInstructions("practice");
	const prober = composeInstructions("prober");
	const side = composeSideChatInstructions();
	for (const prompt of [teacher, practice, prober, side]) {
		assert.match(prompt, /Keep every assessment free of tutor visuals/);
		assert.match(prompt, /Preserve original source material essential to the task/);
		assert.doesNotMatch(prompt, /Use it maximally/);
	}
	assert.match(teacher, /both predictions and checks free of tutor visuals/);
	assert.match(teacher, /fresh case with changed values/);
	assert.match(teacher, /After a miss, locate the first mistaken connection/);
	assert.match(practice, /After `conclude`, a brief worked visual/);
	assert.match(prober, /Give probes and recall questions in words/);
	for (const prompt of [prober, practice, side]) assert.doesNotMatch(prompt, /chimp-figure/);
	const samples = Array.from(teacher.matchAll(/```chimp-figure\n([\s\S]*?)\n```/g), match => parseExample(match[1]!));
	assert.deepEqual(samples.map(item=>item?.kind), ["motion", "line"]);
});

test("local figures take bounded data and reject partial, arbitrary or ambiguous specifications", () => {
	assert.deepEqual(parseExample(motion), {kind:"motion", initial:6, acceleration:-2, duration:6});
	assert.deepEqual(parseExample('{"kind":"line","slope":0,"intercept":-1.5}'),{kind:"line",slope:0,intercept:-1.5});
	for (const source of [
		"", "{", "null", "[]", motion.slice(0,-1), motion.replace('"duration":6','"duration":0'),
		motion.replace('"initial":6','"initial":"6"'), motion.replace("-2","1e400"), motion.replace("-2","0.0000001"),
		motion.replace("motion","custom"), motion.replace("}",',"html":"<script>bad()</script>"}'),
		'{"kind":"line","intercept":5}', ' '.repeat(513)+motion,
	]) assert.equal(parseExample(source), null);
});

test("the track bounds include interior turns, reversed axes, a stationary cart and both endpoints", () => {
	const run = {initial:6, acceleration:-2, duration:6};
	const track = motionTrack(run);
	assert.equal(track.turn,3);
	assert.equal(track.min,0);
	assert.equal(track.max,9);
	assert.deepEqual([2,3,4].map(t => motionAt(run,t)), [
		{time:2,displacement:8,velocity:2}, {time:3,displacement:9,velocity:0}, {time:4,displacement:8,velocity:-2},
	]);
	assert.equal(track.percent(9),100);
	const left = motionTrack({initial:-6, acceleration:2, duration:8});
	assert.equal(left.min,-9);
	assert.equal(left.max,16);
	assert.equal(left.percent(0),36);
	assert.equal(motionTrack({...run,duration:3}).turn,null);
	assert.equal(motionTrack({...run,acceleration:0}).turn,null);
	assert.equal(motionTrack({initial:0,acceleration:0,duration:1}).percent(0),50);
});

test("visual timing follows the current attempt, never selection, folding or another check's reveal", () => {
	const empty = {questionId:null, requiresReveal:false, practicing:false};
	assert.equal(hideTutorVisuals(empty,"older"),false);
	assert.equal(hideTutorVisuals({...empty,practicing:true},null),true);
	assert.equal(hideTutorVisuals({...empty,pluginQuestion:true},null),true);
	const pose = (tool: string, type: string, phase: string) => ({
		...empty, questionId:"q",tool,requiresReveal:questionNeedsReveal(tool,{type},phase),
	});
	for (const tool of ["quiz","explain"]) {
		const check = pose(tool,"check","teach");
		assert.equal(hideTutorVisuals(check,null),false);
		assert.equal(hideTutorVisuals(check,"older"),false);
		assert.equal(hideTutorVisuals(check,"q"),true);
		assert.equal(hideTutorVisuals(pose(tool,"predict","teach"),null),true);
	}
	for (const tool of ["probe","recall"]) assert.equal(hideTutorVisuals(pose(tool,"","probe"),null),true);
	assert.equal(hideTutorVisuals(pose("ask_user_question","","teach"),null),false);
	const plugin = {...empty,pluginQuestion:true,requiresReveal:true,questionId:"plugin"};
	assert.equal(hideTutorVisuals(plugin,null),false);
	assert.equal(hideTutorVisuals(plugin,"plugin"),true);
});

test("a hidden drawing leaves its teaching text, math and ordinary code intact, with no source leak", () => {
	const passage = "Speed and direction. $x^2$"+example(motion)+"\n\n```mermaid\ngraph LR\n A[Push] --> B[Motion]\n```\n\n```text\nregular code\n```";
	const render = (hidden: boolean, teaching: boolean, content = passage) => renderToStaticMarkup(
		<TutorVisualsHidden.Provider value={hidden}>
			<InTeachingPassage.Provider value={teaching}>
				<MessageResponse>{content}</MessageResponse>
			</InTeachingPassage.Provider>
		</TutorVisualsHidden.Provider>,
	);
	assert.match(render(false,true), /data-example="motion"/);
	assert.match(render(false,true), /data-testid="md-mermaid"/);
	for (const teaching of [true,false]) {
		const hidden = render(true,teaching);
		assert.doesNotMatch(hidden,/data-example=|md-mermaid|chimp-figure|acceleration|Push/);
		assert.match(hidden,/Speed and direction/);
		assert.match(hidden,/katex/);
		assert.match(hidden,/regular code/);
	}
	assert.doesNotMatch(render(false,false,example(motion)), /data-example=/);
	const bad = render(false,true,example('{"kind":"<script>bad()</script>"}'));
	assert.match(bad, /couldn’t be drawn/);
	assert.doesNotMatch(bad, /bad\(\)/);
});

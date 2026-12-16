import assert from "node:assert/strict";
import { test } from "node:test";
import { typedSheet } from "../components/voice-field.tsx";
import { givenValue } from "../components/voice-rows.tsx";

test("changing a given recalculates later work and the trace without interpreting reasoning", () => {
	for (const b of [3,-2]) {
		const sheet = typedSheet(`b=${b}\nb=9\nf(x)=b*x^2\nf(2)`, new Set([1]));
		assert.equal(sheet.work?.curves?.[0]?.values[120], b*4);
		assert.ok(sheet.markdown.includes("\nb=9\n"));
		assert.ok(sheet.markdown.endsWith("= " + b*4 + "$"));
		assert.equal(sheet.work?.steps[1]?.kind, "text");
	}
});
test("a trace keeps undefined values out of the path and never adds samples to the answer", () => {
	const sheet = typedSheet("f(x)=1/x");
	assert.equal(sheet.work?.curves?.[0]?.values[100], null);
	assert.equal(sheet.work?.curves?.[0]?.values[110], 1);
	assert.equal(sheet.markdown.split("\n").length, 1);
	assert.equal(typedSheet("v(t)=2*t+1").work?.curves?.[0]?.values[120], 5);
});
test("sliders only rewrite a literal scalar, preserving units", () => {
	assert.deepEqual(givenValue("v_i = -1.2 m/s"), {prefix:"v_i = ", value:-1.2, suffix:" m/s"});
	for (const s of ["x=1/2","x=b+2","f(t)=4","x=3*4"]) assert.equal(givenValue(s), undefined);
});

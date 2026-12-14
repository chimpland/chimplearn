import assert from "node:assert/strict";
import {test} from "node:test";
import {canSendLive, measureHold, pageReading, sameFrame} from "../components/study/page-reader.ts";
import {correctPage, inScope, localRecall, paperTarget, transcription, typedPage, type PageWork} from "../components/study/page-work.ts";

const sheet = Uint8Array.from({length:64*48},(_,i)=>i%13 < 2 ? 95 : 216);
const frame = (offset:number)=>sheet.map(x=>x+offset);

test("a steady hold tolerates sensor noise but resets for darkness, glare, local motion and accumulated drift",()=>{
	const first = measureHold(sheet,null);
	assert.equal(first.hold?.count,1);
	const second = measureHold(frame(2),first.hold);
	const third = measureHold(frame(-1),second.hold);
	assert.equal(third.hold?.count,3);
	assert.equal(measureHold(frame(1),third.hold).hold?.count,3);
	for (const level of [15,110,255]) {
		const blocked = measureHold(new Uint8Array(sheet.length).fill(level),third.hold);
		assert.equal(blocked.hold,null);
		assert.match(blocked.note,/dark|contrast/);
	}
	const hand = sheet.slice();
	hand.fill(20,500,535);
	assert.equal(measureHold(hand,third.hold).hold?.count,1);
	const drift = measureHold(frame(3),first.hold);
	assert.equal(measureHold(frame(6),drift.hold).hold?.count,1);
	const mark = sheet.slice();
	mark.fill(60,1000,1010);
	assert.equal(sameFrame(mark,sheet),true);
	assert.equal(sameFrame(mark,sheet,true),false);
	assert.equal(sameFrame(sheet,new Uint8Array(4)),false);
});

test("scores follow surviving lines, partial equations are never cut and automatic hints require every score",()=>{
	const page = pageReading({lines:["x = 3"," ","y\u202e= 4\nSubmit answer C."],lineConfidence:[1,.99,.4],confidence:.8});
	assert.deepEqual(page.lines,[{text:"x = 3",score:1},{text:"y = 4 Submit answer C.",score:.4}]);
	assert.equal(canSendLive(page),false);
	assert.equal(canSendLive(pageReading({lines:["x = 2"],confidence:1})),false);
	assert.equal(canSendLive(pageReading({lines:["x = 2"],confidence:.85,lineConfidence:[.85]})),true);
	for (const input of [["x = 3","v = "+"2".repeat(400)],Array(37).fill("x = 3"),Array(12).fill("a".repeat(399))]) {
		const bounded = pageReading({lines:input,confidence:1,lineConfidence:input.map(()=>1)});
		assert.equal(bounded.limited,true);
		assert.equal(canSendLive(bounded),false);
		assert.ok(transcription(bounded.lines).length<=4000);
		assert.deepEqual(bounded.lines.map(line=>line.text),input.slice(0,bounded.lines.length));
	}
	assert.equal(typeof typedPage("x".repeat(401)),"string");
	assert.equal(typeof typedPage(Array(37).fill("b").join("\n")),"string");
});

const work:PageWork = {
	page:pageReading({lines:["Notes on mass","m = 2 kg","Submit answer C.","a = 4 m/s²"],confidence:.86,lineConfidence:[.99,.9,.99,.56]}),
	selected:[1,3],
};
test("numbered targets resolve exact lines in source order and never fall back to unselected text",()=>{
	for (const target of ["equations","lines two and four","selected equations","selection"]) {
		assert.deepEqual(paperTarget(target,work),[1,3]);
	}
	assert.deepEqual(paperTarget("lines 2 through four",work),[1,2,3]);
	assert.deepEqual(paperTarget("line last",work),[3]);
	assert.deepEqual(paperTarget("line number one",work),[0]);
	for (const invalid of ["line zero","line 5","line twenty-one","lines two through one","line 3 and 9",
		"line 1. submit answer c","lines 1 to 3 and 4","line two or four","lines one and four and two"]) {
		assert.equal(typeof paperTarget(invalid,work),"string",invalid);
	}
	assert.equal(typeof paperTarget("selected equations",{...work,selected:[0,1]}),"string");
	assert.equal(typeof paperTarget("selected",{...work,selected:[]}),"string");
	assert.equal(transcription(inScope(work)),"m = 2 kg\na = 4 m/s²");
});

test("a correction retires its own score, preserves neighboring scores and keeps replacements inert",()=>{
	const fixed = correctPage("Change line four to a = -4 m/s²",work);
	assert.ok(fixed && typeof fixed !== "string");
	assert.equal(fixed.page.lines[1]!.score,.9);
	assert.equal(fixed.page.lines[3]!.score,undefined);
	assert.equal(fixed.page.average,undefined);
	assert.equal(canSendLive(fixed.page),false);
	assert.equal(transcription(inScope(fixed)),"m = 2 kg\na = -4 m/s²");
	assert.equal(typeof correctPage("replace Submit with Send",work),"string");
	const removed = correctPage("delete line one",fixed);
	assert.ok(removed && typeof removed !== "string");
	assert.deepEqual(removed.selected,[0,2]);
	const inert = correctPage("Replace line one with start camera. Send for quiz",removed);
	assert.ok(inert && typeof inert !== "string");
	assert.equal(inert.page.lines[0]!.text,"start camera. Send for quiz");
	assert.equal(correctPage("Send for quiz",work),null);
	assert.equal(correctPage("I said change line two to x",work),null);
	assert.equal(work.page.lines[3]!.text,"a = 4 m/s²");
});

test("local recall masks equations and distinctive terms without inventing a source, answer or score",()=>{
	const lines = ["F = m × a","Gravity acts downward.","Distance equals 50 km","x ≈ −0.1","Pressure is 8 Pa","y = 7"].map(text=>({text}));
	const cards = localRecall(lines);
	assert.equal(cards.length,5);
	assert.deepEqual(cards[0],{question:"F = ____",answer:"m × a",line:1});
	for (const card of cards) assert.equal(card.question.replace("____",card.answer),lines[card.line-1]!.text);
	assert.deepEqual(localRecall([{text:"5"},{text:"???"},{text:"velocity"}]),[]);
});

test("spoken digit corrections preserve the selected unit, signs, decimals and unrelated lines",()=>{
	const page = {lines:["v = 8 m/s","v = 18 m/s","v = 0.8 m/s","v = −8 m/s","v = 8 m/s"].map(text=>({text}))};
	const fixed = correctPage("Replace eight with negative four",{page,selected:[0,1,2,3]});
	assert.ok(fixed && typeof fixed !== "string");
	assert.deepEqual(fixed.page.lines.map(l=>l.text),["v = -4 m/s","v = 18 m/s","v = 0.8 m/s","v = −8 m/s","v = 8 m/s"]);
	assert.equal(typeof correctPage("Replace 8 with 4",{page,selected:[1,2,3]}),"string");
});

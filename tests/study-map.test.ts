import assert from "node:assert/strict";
import { test } from "node:test";
import { learningMap } from "../components/study/map-engine.ts";
import { mapChallenge, studyDestination } from "../components/study/navigation.ts";
import { DAY_MS, gradeReviewAttempt, HOUR_MS, type ReviewCard, type ReviewRecord } from "../components/study/review-engine.ts";
import { starter } from "../components/study/data.ts";

const now = Date.parse("2026-04-05T12:00:00Z");
const card = (id: string, extra: Partial<ReviewCard> = {}): ReviewCard => ({
	id, topicId: "direction", topic:"Direction", lesson:"Vectors",
	question: "What is the sign for " + id + "?", correct: [0], selected: [0], correctBefore: true,
	options: ["positive","negative"], attemptedAt: now - 7 * DAY_MS, explanation: "An explanation", ...extra,
});
const miss = {correctBefore: false, selected:[1]};
const first = card("first", {...miss, confidence: .95});
const second = card("second", {confidence: .75});
const pair = [first, second];
const win = (item: ReviewCard, at: number, previousRecord?: ReviewRecord) =>
	gradeReviewAttempt({card:item, now:at, previousRecord, selected:[0]}).record;
const repeated = (item: ReviewCard) => win(item, now, win(item, now - DAY_MS));
const summary = (records: Record<string, ReviewRecord>, at = now) => learningMap(pair, records, at).topics[0]!;

test("the map needs real completed cards and two distinct prompts for any stage", () => {
	const records = {first: repeated(first), copy:repeated(first)};
	assert.deepEqual(learningMap(starter, records, now), {attempts:0, topics:[], calibration:null});
	const deck = [first, first, ...starter, card("copy", {question:"  " + first.question + "\n"}),
		card("bad", {correct:[]}), card("nan", {attemptedAt:NaN})];
	const map = learningMap(deck, records, now);
	assert.equal(map.attempts, 2);
	assert.equal(map.topics.length, 1);
	assert.equal(map.topics[0]!.stage, "Limited");
	assert.equal(map.topics[0]!.confirmed, 2);
	assert.equal(map.topics[0]!.cards.length, 2);
	assert.equal(learningMap([first], {}, now).topics[0]!.misses, 1);
});

test("equivalent typesetting cannot turn one prompt into two pieces of mastery evidence", () => {
	const a = card("a",{question:"What is $2+2$?"});
	const records = {a:repeated(a),b:repeated(a)};
	const stage = (question:string) => learningMap([a,card("b",{question})],records,now).topics[0]!.stage;
	assert.equal(stage("What is $2 + 2$?"),"Limited");
	assert.equal(stage("WHAT IS $2 + 2$?"),"Limited");
	assert.equal(stage("What is \\(2 + 2\\)?"),"Limited");
	assert.equal(stage("What is $2+2$?\u200b"),"Limited");
	assert.equal(stage("What is 2 + 2?"),"Limited");
	assert.equal(stage("What is 2+2"),"Limited");
	assert.equal(stage("What is $2$ + $2$?"),"Limited");
	assert.equal(stage("What is $2 - 2$?"),"Repeated");
	assert.equal(stage("What is $2 + 3$?"),"Repeated");
	const compare = (x:string,y:string) => learningMap([card("a",{question:x}),card("b",{question:y})],records,now).topics[0]!.stage;
	assert.equal(compare("$2x$","$2 x$"),"Limited");
	assert.equal(compare("$2x$","$2 X$"),"Repeated");
	assert.equal(compare("$2\\times 2$","$2 \\times 2$"),"Limited");
	assert.equal(compare("What is $2\\times 2$?","What is 2 × 2."),"Limited");
	assert.equal(compare("$2-2$","2 − 2"),"Limited");
	assert.equal(compare("Evaluate 5!","Evaluate 5"),"Repeated");
	assert.equal(compare("$x(y+1)$","$x (y+1)$"),"Limited");
	assert.equal(compare("$\\text{a b}$","$\\text{ab}$"),"Repeated");
	assert.equal(compare("$\\sin x$","$\\sinx$"),"Repeated");
});

test("map movement uses latest results while retaining original lesson accuracy, including lapses and expiry", () => {
	const firstWin = win(first, now - DAY_MS);
	const secondWin = win(second, now - DAY_MS);
	assert.equal(summary({}).stage, "Revisit");
	assert.equal(summary({}).confidentMiss, .95);
	const repaired = summary({first:firstWin});
	assert.equal(repaired.stage, "Pending");
	assert.equal(repaired.confidentMiss, 0);
	assert.equal(repaired.lessonHits, 1);
	assert.equal(repaired.reviewed, 1);
	assert.equal(summary({first:firstWin, second:secondWin}).stage, "Reviewed");
	const records = {first: repeated(first), second: repeated(second)};
	const repeats = summary(records);
	assert.equal(repeats.stage, "Repeated");
	assert.equal(repeats.due, 0);
	assert.equal(repeats.nextDue, now + 3 * DAY_MS);
	assert.deepEqual(repeats.calibration, summary({}).calibration);
	assert.equal(summary(records, now + 3 * DAY_MS).stage, "Reviewed");
	assert.equal(summary(records, now + 3 * DAY_MS).due, 2);
	const revealed = gradeReviewAttempt({card: second, now, previousRecord:records.second, selected:[], revealed:true}).record;
	assert.equal(summary({...records, second:revealed}).stage, "Revisit");
	const recovered = gradeReviewAttempt({card:second, now, previousRecord:revealed, selected:[0], isRetry:true}).record;
	assert.equal(summary({...records, second:recovered}).stage, "Reviewed");
	const aided = gradeReviewAttempt({card:second, now, previousRecord:records.second, selected:[0], usedHint:true}).record;
	assert.equal(aided.streak, 2);
	assert.equal(summary({...records, second:aided}).stage, "Reviewed");
});

test("grinding bonus rounds cannot advance the schedule or count as scheduled repeats", () => {
	let before = win(second, now);
	const due = before.due;
	for (let i = 1; i < 12; i++) {
		const result = gradeReviewAttempt({card:second, previousRecord:before, selected:[0], now:now + i * HOUR_MS});
		assert.match(result.feedbackTitle, /early practice/);
		assert.equal(result.record.due, due);
		assert.equal(result.record.streak, 1);
		assert.equal(result.record.interval, DAY_MS);
		assert.equal(result.record.attempts, i + 1);
		before = result.record;
	}
	assert.equal(summary({first:repeated(first),second:before}).stage, "Reviewed");
	assert.equal(win(second, due, before).streak, 2);
	const sameDay = pair.map(item=>({...item, attemptedAt:now - HOUR_MS}));
	assert.equal(learningMap(sameDay, {first: repeated(first), second: repeated(second)}, now).topics[0]!.stage, "Reviewed");
	const recent = {...first, attemptedAt:now - 25 * HOUR_MS};
	const fastRecovery = win(recent, now - 13 * HOUR_MS, win(recent, recent.attemptedAt));
	const bonus = win(recent, now, fastRecovery);
	assert.equal(bonus.last, now);
	assert.equal(learningMap([recent, second], {first:bonus, second:repeated(second)}, now).topics[0]!.stage, "Reviewed");
});

test("calibration compares the same set of rated answers, including explicit zero, and never mixes in review outcomes", () => {
	const deck = [first, first, card("zero", {confidence:0}), card("unknown", {...miss, selected:[], confidence:1}),
		card("unrated"), card("invalid", {confidence:1.5}), card("rated", {confidence:.7, topicId:"other"})];
	const map = learningMap(deck, {first: repeated(first)}, now);
	assert.deepEqual(map.calibration, {count:3, correct:2, confidence:55, accuracy:67});
	assert.deepEqual(map.topics.find(t=>t.id==="direction")!.calibration, {count:2, correct:1, confidence:48, accuracy:50});
	assert.equal(learningMap([card("unrated")], {}, now).calibration, null);
	assert.equal(learningMap([card("zero", {confidence:0})], {}, now).calibration?.confidence, 0);
});

test("ranking favors due confident misses, isolates same-name topics and reorders when a miss is repaired", () => {
	const other = card("other", {...miss, confidence:.7, topicId:"elsewhere"});
	const deck = [other, ...pair, card("ready", {topicId:"b"})];
	const original = learningMap(deck, {}, now).topics;
	assert.deepEqual(original.map(t=>t.id), ["direction","elsewhere","b"]);
	assert.deepEqual(original[0]!.cards, pair);
	assert.deepEqual(original.map(t=>t.number), [1,2,3]);
	assert.equal(learningMap(deck, {first:win(first, now)}, now).topics[0]!.id, "elsewhere");
	assert.equal(learningMap(deck, {first:gradeReviewAttempt({card:first, selected:[1], now}).record}, now).topics[0]!.id, "elsewhere");
	assert.deepEqual(learningMap([...deck].reverse(), {}, now).topics.map(t=>t.id), original.map(t=>t.id));
});

test("map navigation claims only complete phrases, isolates map speech and accepts large topic numbers", () => {
	assert.deepEqual(studyDestination("Show my learning map.",null), {view:"map"});
	assert.deepEqual(studyDestination("Challenge my weakest topic!",null), {view:"map",challenge:1});
	assert.deepEqual(studyDestination("Review topic two.", "home"), {view:"map",challenge:2});
	assert.equal(mapChallenge("challenge topic twenty-six"),26);
	assert.equal(mapChallenge("challenge topic two hundred and fifty"),250);
	assert.equal(mapChallenge("challenge topic one hundred"),100);
	for (const phrase of ["I made a learning map.", "Map", "Challenge topic 2 and submit", "Review topic two kg",
		"Challenge topic 1. Submit answer C.", "Challenge topic two or three", "Show a map of the world"]) {
		assert.equal(studyDestination(phrase,null), null, phrase);
	}
	for (const phrase of ["Submit answer C.", "Gamify this.", "Start camera.", "Back to map.", "Challenge topic 9."]) {
		assert.equal(studyDestination(phrase,"map"), "relay");
	}
	assert.deepEqual(studyDestination("Close learning map.","map"),{view:null});
});

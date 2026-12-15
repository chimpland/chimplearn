// Only called by the local Chimplearn build, with smoke-server's disposable
// LH_DATA_DIR. Never start Electron or invoke a configured model here.
import assert from "node:assert/strict";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function verifyStudyServer(origin, dataDir) {
	const page = await fetch(origin, { signal: AbortSignal.timeout(5000) });
	assert.equal(page.status, 200);
	const home = await page.text();
	assert.match(home, /<html[^>]+data-lh-theme="chimpland"/);
	assert.match(home, /data-testid="sample-session"/);
	assert.match(home, /The runaway banana/);
	assert.doesNotMatch(home, /sample-pointer|aria-label="Sample lesson"[^>]*role="dialog"/);
	const sample = await fetch(origin + "/chat/sample/banana", {signal: AbortSignal.timeout(5000)});
	assert.equal(sample.status, 200);
	const example = await sample.text();
	assert.match(example, /data-session-surface/);
	assert.match(example, /sample-pointer/);
	assert.match(example, /data-testid="answered-card"/);
	assert.match(example, /class="voice-paper"/);
	const { chats } = await (await fetch(origin + "/api/chats", {signal: AbortSignal.timeout(5000)})).json();
	assert.ok(!chats.some(chat => chat.id === "sample/banana" || chat.title === "The runaway banana"));
	for (const file of ["lexend-deca.woff2", "lexend-deca-latin-ext.woff2", "lexend-deca-vietnamese.woff2",
		"reenie-beanie.ttf", "cmunrm.woff", "cmunbx.ttf"]) {
		const font = await fetch(origin + "/fonts/" + file, { signal: AbortSignal.timeout(5000) });
		assert.equal(font.status, 200, file);
		assert.match(font.headers.get("content-type") ?? "", /^font\//, file);
		assert.ok((await font.arrayBuffer()).byteLength > 10_000, file);
	}
	console.log("[smoke-study] Chimpland first paint, built-in sample session, saved chat isolation and all six local font files passed.");
	const id = "study_smoke";
	const createdAt = "2026-01-05T00:00:00Z";
	const path = join(dataDir, "chats", id + ".json");
	const url = origin + "/api/study";
	const call = (id,nodeId) => ({role:"assistant",content:[
		{type:"toolCall", name:"quiz", id, arguments:{nodeId, solution:"excluded answer key"}},
	]});
	const record = {
		id, title:"Synthetic forces lesson", createdAt, updatedAt:createdAt,
		tree:{nodes:[{id:"push",title:"Friction"},{id:"release",title:"excluded topic"}]},
		messages:[
			call("graded","push"),
			{role:"toolResult", toolName:"quiz", toolCallId:"graded", isError:false,
				content:[{type:"text",text:"excluded transcript"}],
				details:{kind:"quiz",questionText:"Which way does friction act?",answeredAt:createdAt,
					options:[{index:1,label:"Right"},{index:2,label:"Left"}],
					correctIndices:[2],answers:[{index:1}],correct:false,confidence:85,
					thinking:"excluded reasoning", readingThinking:"excluded reading",images:["excluded image"]}},
			call("pending","release"),
		],
	};
	mkdirSync(join(dataDir,"chats"),{recursive:true});
	writeFileSync(path,JSON.stringify(record),{flag:"wx",mode:0o600});
	try {
		const response = await fetch(url,{signal:AbortSignal.timeout(5000)});
		assert.equal(response.status,200);
		assert.match(response.headers.get("cache-control") ?? "",/no-store/);
		const {cards} = await response.json();
		const found = cards.filter(card=>card.lesson===record.title);
		assert.equal(found.length,1);
		assert.equal(found[0].topic,"Friction");
		assert.match(found[0].topicId,/^[0-9a-f]{32}$/);
		assert.deepEqual(found[0].selected,[0]);
		assert.deepEqual(found[0].correct,[1]);
		assert.equal(found[0].confidence,.85);
		assert.doesNotMatch(JSON.stringify(found),/excluded|study_smoke|pending/);
		// Both requests must stop before model lookup, even on a configured host.
		for (const [headers,expected] of [[{},403],[{"x-chimplearn-guide":"1"},400]]) {
			const reply = await fetch(url,{
				method:"POST", headers:{origin,"content-type":"application/json",...headers},
				body:JSON.stringify({kind:"coach",text:"a = 4",image:"unsupported"}),
				signal:AbortSignal.timeout(5000),
			});
			assert.equal(reply.status,expected);
			await reply.body?.cancel();
		}
		console.log("[smoke-study] Graded card, topic, privacy and text-only request checks passed.");
	} finally {
		unlinkSync(path);
	}
}

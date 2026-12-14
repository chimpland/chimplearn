import { strict as assert } from "node:assert";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { createTeacherAgent } from "../src/agent/teacher-agent.ts";
import { ANTIGRAVITY_MODELS } from "../src/agent/antigravity/provider.ts";
import { closeLiveAcpSession, createAcpFrontendAgent } from "../src/agent/antigravity/acp-agent.ts";
import type { AcpMcpServerConfig } from "../src/agent/antigravity/mcp-server.ts";
import { danglingQuestionOf, type LhMessage } from "../src/core/native-messages.ts";

const original = process.env.LH_CHIMPLEARN;
process.env.LH_CHIMPLEARN = "1";
after(() => {
	if (original === undefined) delete process.env.LH_CHIMPLEARN;
	else process.env.LH_CHIMPLEARN = original;
});

const quiz = {
	question: "Which orbit is closest to the Sun?", type: "check",
	options: [{label:"Venus"}, {label:"Mercury"}, {label:"Mars"}],
	correctAnswer: "Mercury", explanation: "Mercury orbits inside Venus.", nodeId: "orbit",
};

function answer(correct = false, questionType = "check"): AgentMessage {
	return { role: "toolResult", toolName: "quiz", toolCallId: "prior", isError: false, timestamp: 1,
		content: [{ type:"text", text:correct ? "Mercury" : "Mars" }], details: {kind:"quiz", correct, questionType} };
}

type Step = "private" | "teach" | "quiz" | "bad-key" | "verdict";

// The CLI side of ACP runs in memory. Exercise the actual per-session
// MCP listener, direct tool execution, adapter events and cancellation.
function harness(rounds: Step[][]) {
	const replies: { isError: boolean; content: {text:string}[] }[] = [];
	let prompts = 0, starts = 0, cancellations = 0;
	const runAcp = () => {
		starts++;
		const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough();
		const send = (message: object) => stdout.write(JSON.stringify({jsonrpc:"2.0", ...message})+"\n");
		let server: AcpMcpServerConfig;
		stdin.on("data", async (bytes: Buffer) => {
			const { id, method, params } = JSON.parse(bytes.toString("utf8"));
			if (method === "session/cancel") { cancellations++; return; }
			if (method === "session/new") {
				server = params.mcpServers[0];
				send({id, result:{sessionId:"fixture"}});
			} else if (method === "session/prompt") {
				try {
					for (const step of rounds[prompts++]!) {
						if (step === "quiz" || step === "bad-key") {
							const args = step === "quiz" ? quiz : {...quiz, correctAnswer:"Pluto"};
							const res = await fetch(server.url, {
								method: "POST", signal: AbortSignal.timeout(5000),
								headers: { ...Object.fromEntries(server.headers.map(h=>[h.name,h.value])), "content-type":"application/json" },
								body: JSON.stringify({jsonrpc:"2.0",id:replies.length+1,method:"tools/call",params:{name:"quiz",arguments:args}}),
							});
							replies.push((await res.json()).result);
						} else {
							const text = step === "verdict" ? "Incorrect." : "Trace outward from the Sun. Mercury comes before Venus and Mars.";
							send({method:"session/update",params:{sessionId:"fixture",update:{
								sessionUpdate:step === "private" ? "agent_thought_chunk" : "agent_message_chunk",
								content:{type:"text",text},
							}}});
						}
					}
					send({id,result:{stopReason:"end_turn"}});
				} catch (error) { send({id,error:{code:-1,message:String(error)}}); }
			} else send({id,result:{}});
		});
		return Object.assign(new EventEmitter(), {stdin,stdout,stderr,kill:()=>true}) as unknown as ChildProcessWithoutNullStreams;
	};
	async function turn(messages: AgentMessage[], chatId?:string) {
		const base = createTeacherAgent(undefined, {messages, engine:{model:ANTIGRAVITY_MODELS[0]!,level:"low",
			streamFn:()=>{throw new Error("The test must take the direct ACP path");}}});
		const agent = createAcpFrontendAgent(base,{runAcp,chatId});
		await agent.continue();
		return {messages:base.state.messages, pending:danglingQuestionOf(base.state.messages.map((m,i) => ({...m,id:String(i)} as LhMessage))), starts, cancellations};
	}
	return {replies,turn};
}

test("a direct ACP check after a miss needs learner-visible teaching first", async () => {
	const {replies,turn} = harness([["private","quiz","teach","quiz"]]);
	const {pending,cancellations} = await turn([answer()]);
	assert.deepEqual(replies.map(r=>r.isError),[true,false]);
	assert.match(replies[0]!.content[0]!.text,/missing step/);
	assert.equal(pending?.tool,"quiz");
	assert.equal(cancellations,1);
});

test("a warm ACP session rechecks the latest answer and bounds repeated silent attempts", async () => {
	const {replies,turn} = harness([["quiz"],["verdict","quiz","quiz"]]);
	const id = "synthetic-teaching";
	try {
		const first = await turn([answer(true)],id);
		assert.ok(first.pending);
		const next = await turn([...first.messages, {...answer(),toolCallId:first.pending.toolCallId} as AgentMessage],id);
		assert.equal(next.starts,1);
		assert.deepEqual(replies.map(r=>r.isError),[false,true,true]);
		assert.equal(next.cancellations,2);
		assert.ok(!next.pending);
	} finally { await closeLiveAcpSession(id); }
});

test("invalid direct quiz inputs return an MCP error and never pose a question", async()=>{
	const {replies,turn} = harness([["bad-key"]]);
	const {pending,cancellations} = await turn([answer(true)]);
	assert.match(replies[0]!.content[0]!.text,/Pluto/);
	assert.equal(replies[0]!.isError,true);
	assert.ok(!pending);
	assert.equal(cancellations,0);
});

test("predictions and agents without the teaching rule keep their existing sequence", async()=>{
	const {replies,turn} = harness([["quiz"],["quiz"]]);
	await turn([answer(false,"predict")]);
	process.env.LH_CHIMPLEARN = "0";
	try { await turn([answer()]); } finally { process.env.LH_CHIMPLEARN = "1"; }
	assert.deepEqual(replies.map(r=>r.isError),[false,false]);
});

import { strict as assert } from "node:assert";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { createTeacherAgent } from "../src/agent/teacher-agent.ts";
import { modelFromAntigravityOffer } from "../src/agent/antigravity/catalog.ts";
import { closeLiveAcpSession, commitLiveAcpSession, createAcpFrontendAgent } from "../src/agent/antigravity/acp-agent.ts";
import type { AntigravityResumeReference } from "../src/core/antigravity-resume.ts";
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

const model = modelFromAntigravityOffer({ id: "gemini-4-neon", name: "Gemini Neon" });
const offer = { configOptions: [{ id: "model", type: "select", currentValue: model.id, options: [{ value: model.id, name: model.name }] }] };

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
		let buffered = "";
		stdin.on("data", (bytes: Buffer) => {
			buffered += bytes.toString("utf8");
			const lines = buffered.split("\n");
			buffered = lines.pop()!;
			for (const line of lines) if (line.trim()) void handle(JSON.parse(line));
		});
		const handle = async ({ id, method, params }: { id?: number; method: string; params?: any }) => {
			if (method === "session/cancel") { cancellations++; return; }
			if (method === "initialize") {
				send({id, result:{protocolVersion:1, agentInfo:{name:"Antigravity ACP Server", version:"1.5.28"},
					agentCapabilities:{mcpCapabilities:{http:true}, sessionCapabilities:{resume:{}, close:{}}}}});
			} else if (method === "session/new" || method === "session/resume") {
				server = params.mcpServers[0];
				await fetch(server.url, {method:"POST", headers:{...Object.fromEntries(server.headers.map(h=>[h.name,h.value])),"content-type":"application/json"},
					body:JSON.stringify({jsonrpc:"2.0",id:"list",method:"tools/list"})});
				send({id, result:method === "session/new" ? {sessionId:"fixture", ...offer} : offer});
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
		};
		const child = Object.assign(new EventEmitter(), {stdin,stdout,stderr,exitCode:null as number|null,signalCode:null,kill:()=>{
			child.exitCode = 0; stdout.end(); stderr.end(); child.emit("close",0,null); return true;
		}});
		return child as unknown as ChildProcessWithoutNullStreams;
	};
	// Upstream ACP continues saved history only through a durable handoff:
	// the earlier messages are history and the last answer is the new input.
	async function turn(messages: AgentMessage[], warmId?: string, resume?: AntigravityResumeReference, inputStart = messages.length - 1) {
		const base = createTeacherAgent(undefined, {messages, engine:{model,level:"low",
			streamFn:()=>{throw new Error("The test must take the direct ACP path");}}});
		const chatId = warmId ?? `teaching-${randomUUID()}`;
		const agent = createAcpFrontendAgent(base,{runAcp,chatId,resume,invalidateResume(){},historyHandoff:{inputStart}});
		try { await agent.continue(); }
		finally { if (!warmId) await closeLiveAcpSession(chatId); }
		// Like a save, drop the in-memory "Question posed" placeholder result.
		const saved = base.state.messages.filter(m => !(m.role === "toolResult" && m.toolName === "quiz" && !m.isError && m.details === null));
		return {messages:saved, pending:danglingQuestionOf(saved.map((m,i) => ({...m,id:String(i)} as LhMessage))), starts, cancellations};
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

test("a resumed ACP session rechecks the latest answer and bounds repeated silent attempts", async () => {
	const {replies,turn} = harness([["quiz"],["verdict","quiz","quiz"]]);
	const id = `synthetic-teaching-${randomUUID()}`;
	try {
		const first = await turn([answer(true)],id,undefined);
		assert.ok(first.pending);
		const reference = commitLiveAcpSession(id, first.messages);
		assert.ok(reference);
		const next = await turn([...first.messages, {...answer(),toolCallId:first.pending.toolCallId} as AgentMessage],id,reference,first.messages.length);
		// Upstream retires the process after each durable run and resumes the
		// same native session in a new one.
		assert.equal(next.starts,2);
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

// Exercises the actual reveal, markdown, late delivery and submission paths
// with no chat store, model, device, or user record.
import { useState } from "react";
import { StickToBottom } from "use-stick-to-bottom";
import { DockOverlay } from "../components/chat";
import { useLessonControls } from "../components/voice-navigation";
import { MessageResponse } from "../components/ai-elements/message";
import { SubagentSteerCard } from "../components/artifacts/steer-card";
import { InTeachingPassage, TutorVisualsHidden, useTeachingVisuals } from "../components/study/teaching-visuals";

const skip = () => {};
const passage = {
	motion: [
		"## Can the cart be at the same place twice?",
		"Compare 2 s and 4 s. At both times the cart is 8 m from the start. It turns at 3 s, so its velocity changes sign.",
		'```chimp-figure\n{"kind":"motion","initial":6,"acceleration":-2,"duration":6}\n```',
		"Position tells us where the cart is. Velocity tells us which way it’s moving. Here $v=6-2t$.",
	],
	line: [
		"## How steep is the line?",
		"Move x from 0 to 2. The height changes from 1 to 5. That’s a rise of 4 over a run of 2.",
		'```chimp-figure\n{"kind":"line","slope":2,"intercept":1}\n```',
		"The slope is $4/2 = 2$. The starting height stays fixed.",
	],
};
const input = {
	type:"check", nodeId:"velocity",
	question:"A cart starts at 0 m moving right at 8 m/s. Its acceleration is −2 m/s². Where is it after 5 s, and which way is it moving? Explain how you know.",
	correctAnswer:"15 m, moving left.",
};
const check = { tool:"explain", messageId:"turn", contentIndex:1, toolCallId:"call", key:"turn-1", input };
const demo = {type:"data-subagent-artifact",data:{kind:"demo",result:{title:"A later demonstration",html:"<p>Changing direction</p>"}}};
const visual = {type:"data-subagent-artifact",data:{kind:"visual",result:{svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><path d="M4 18H145l-8 -7" fill="none" stroke="currentColor"/></svg>'}}};

export function TeachingFixture({kind}) {
	const [finished,finish] = useState(false);
	const [late,deliver] = useState(false);
	const [height,reserve] = useState(0);
	const [column,setColumn] = useState(null);
	useLessonControls(column);
	const pending = finished || kind!=="motion" ? null : check;
	const examples = useTeachingVisuals({questionId:pending?.key ?? null,requiresReveal:!!pending,tool:pending?.tool,practicing:false});
	window.deliverDemo = () => deliver(true);
	return <TutorVisualsHidden.Provider value={examples.hidden}>
		<main data-session-surface="" data-example-fixture="" style={{position:"relative",height:"100dvh"}}>
			<StickToBottom initial={false} className="h-full overflow-hidden">
				<StickToBottom.Content>
					<div ref={setColumn} className="lh-transcript-column lh-source-passage mx-auto max-w-[40rem] px-4 py-4">
						<InTeachingPassage.Provider value={true}>
							<MessageResponse>{passage[kind].join("\n\n")}</MessageResponse>
							{late && <MessageResponse>{"```mermaid\ngraph LR\n A[Push] --> B[Motion]\n```"}</MessageResponse>}
						</InTeachingPassage.Provider>
						{late && <><SubagentSteerCard message={{id:"a",parts:[visual]}}/><SubagentSteerCard message={{id:"b",parts:[demo]}}/></>}
						<div style={{height}}/>
					</div>
				</StickToBottom.Content>
				{kind==="motion" && <DockOverlay pending={pending} requiresReveal={!!pending} onOpenedCheck={examples.reportOpened}
					onSubmitAnswer={()=>finish(true)} onSaveQuestionDraft={skip} onBuiltinPendingInput={()=>false}
					readingThinking="" readingThinkingRevision={0} onReadingThinking={skip}
					practice={null} phase="teach" turns={[]} chatId="example" queuedSteers={[]}
					onReserve={reserve} onOpenPlan={skip} reconciliation="ready" composer={null}/>}
			</StickToBottom>
		</main>
	</TutorVisualsHidden.Provider>;
}

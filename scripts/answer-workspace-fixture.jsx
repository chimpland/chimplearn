import { useAnswerToggle } from "../components/answer-toggle";
// Only imported by the offline lesson layout check. Use the same sizing hooks
// and nested scroll containers as DockOverlay, with synthetic lesson content.
import { useLayoutEffect, useRef, useState } from "react";
import { SideQuestionLink, ReadingSwitch, useLessonReader } from "../components/lesson-reader";
import { SideThreadPanel, SideThreadBody, SideThreadPopover } from "../components/side-thread";
import { MessageResponse } from "../components/ai-elements/message";
import { TopBar } from "../components/top-bar";
import { PhaseChip } from "../components/phase-divider";
import { useDockHeight } from "../components/dock-height";
import { answerWorkspaceWidth, answerDockWidth } from "../components/answer-width";
import { QuestionDock } from "../components/question-dock";
import { PracticeDock } from "../components/practice-dock";
import { ReadingThinkingField } from "../components/reading-thinking";

const cart = [
	"Two carts collide on a level track. Cart A has mass $2.0\\,\\text{kg}$ and moves east at $3.0\\,\\text{m/s}$. Cart B has mass $1.0\\,\\text{kg}$ and starts at rest. They stick together. The external impulse is negligible.",
	"**(a)** Choose a system and a positive direction. Explain why the total momentum of that system is conserved, even though each cart feels a force.",
	"**(b)** Write the momentum equation symbolically, then solve for the common velocity. Give the direction and units.",
	"**(c)** Compare kinetic energy before and after impact. How much energy is transferred to other forms? Explain why this is consistent with your momentum calculation.",
	"**(d)** The same carts now rebound. A student says conservation of momentum means they still have to finish with the same velocity. Evaluate this claim with a numerical counterexample.",
	"**(e)** Would your original system still work if the track were tilted? Discuss the role of the duration of the collision.",
	"Include units and explain your reasoning in each part.",
].join("\n\n");
const frq = { question:cart, type:"check", nodeId:"p", correctAnswer:"Private grading criteria" };
const quiz = {
	question:"A cart moving east slows down. Which way does the change in its momentum point?",
	type:"check", nodeId:"p", explanation:"Its eastward component decreases.", correctAnswer:"West",
	options:["North","West","South","East"].map(value=>({ value, label:value })),
};
const indivisible = {
	...quiz, question: quiz.question + " Use $\\text{" + "momentum".repeat(12) + "}$.",
};
const multi = {
	...quiz, multiSelect: true, correctAnswer: ["North","South"],
	question: "Which two directions are perpendicular to east? Choose both.",
};
const longer = {
	...quiz, question:"A cart moves east on a horizontal surface. The cart slows down, but keeps moving east. Which statement about the change in momentum is correct?",
	options:[
		["East", "It points east because the initial and final velocities both point east."],
		["West", "It points west because the final eastward momentum is smaller than the initial eastward momentum."],
		["Zero", "It is zero because the direction of motion has stayed the same throughout the interval."],
		["Unknown", "We need both the mass of the cart and the duration of the interval to determine the direction."],
	].map(([value,label])=>({value,label})),
};
const skip = ()=>{};
export function MeasuredAnswer({kind, submit}) {
	const scrollRef = useRef(null), blockRef = useRef(null), viewportRef = useRef(null);
	const bodyRef = useRef(null), shellRef = useRef(null), contentRef = useRef(null);
	const [expanded, setExpanded] = useState(true);
	useAnswerToggle(kind, shellRef, expanded, setExpanded);
	const [page,setPage] = useState(null);
	const context = useRef(null);
	const reader = useLessonReader(kind, null, page, context);
	const [width,resize] = useState(innerWidth);
	const [notes,edit] = useState("I’ll check the signs and units before I substitute.");
	useLayoutEffect(()=>{
		const measure=()=>resize(blockRef.current.clientWidth);
		const observer = new ResizeObserver(measure);
		observer.observe(blockRef.current);
		return ()=>observer.disconnect();
	},[]);
	const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
	const split = answerWorkspaceWidth(rem,width);
	const practice = kind === "practice" || kind === "motion";
	const statement = kind === "motion"
		? "A cart speeds up from $5\\,\\text{m/s}$ to $25\\,\\text{m/s}$ in four seconds. Find its average acceleration. What changes if the same increase takes only two seconds?"
		: "A toy cart starts at rest and accelerates uniformly at $3\\,\\text{m/s}^2$. What is its velocity after four seconds?";
	useDockHeight({scrollRef,blockRef,viewportRef,bodyRef,shellRef,contentRef,expanded,enabled:true,
		mode:kind + (split ? "split":"stack"),onScrollbarInset:skip,onHeight:skip});
	return <main data-session-surface="" data-reading-view={reader.reading || undefined} style={{height:"100dvh",display:"flex",flexDirection:"column"}}>
		<TopBar sidebarToggle={false}>
			<span className="min-w-0 flex-1 truncate font-title" data-plugin-chrome-title="">{practice ? "Motion along a line" : "Momentum and impulse"}</span>
			<ReadingSwitch {...reader}/>
			{practice ? <span data-testid="phase-chip" aria-hidden>Practice</span> : <PhaseChip phase="teach"/>}
		</TopBar>
		<div ref={scrollRef} style={{flex:1,minHeight:0,position:"relative"}}>
			<div ref={setPage} className="h-full min-w-0 overflow-y-auto">
				{kind==="integrated" && <div className="lh-transcript-column mx-auto px-6 pt-4">
					<div className="lh-source-passage"><MessageResponse>{"# Direction of a change\n\nTake east as positive. Compare the final momentum with the initial momentum.\n\n$$\n\\Delta p = p_f - p_i\n$$"}</MessageResponse></div>
				</div>}
			</div>
			<div ref={blockRef} style={{position:"absolute",inset:"auto 0 0",paddingBottom:"1.25rem"}}>
				<div data-answer-workspace={split ? "" : undefined} className="mx-auto w-full max-w-[46rem] px-4"
					style={{maxWidth:split ?? answerDockWidth(rem,width-rem,null) ?? undefined}}>
					<div data-dock-viewport="" ref={viewportRef}>
						<div ref={bodyRef}>
							{!practice && <ReadingThinkingField value={notes} onChange={edit} revision={0} claim={false}/>}
							<div ref={shellRef} data-attachment-composer="" className="overflow-hidden rounded-2xl border bg-card shadow-lg">
								<div className="flow-root" ref={contentRef}>
									{practice ? <PracticeDock problemCallId={kind} input={{statement}} expanded={expanded} onExpand={()=>setExpanded(true)} onSubmit={submit}/>
										: <QuestionDock toolName={kind==="parts" ? "explain" : "quiz"} toolCallId={kind} phase="teach"
											input={kind==="parts" ? frq : kind==="reason" ? longer : kind==="multi" ? multi : kind==="indivisible" ? indivisible : quiz} splitWorkspace={!!split} expanded={expanded} onExpand={()=>setExpanded(true)} onSubmit={submit}/>}
								</div>
							</div>
						</div>
					</div>
					<div aria-hidden="true" style={{height:40}}/>
				</div>
			</div>
		</div>
	</main>;
}

// Both presentations use the native side writer. The synthetic reply is
// already present, and no Tutor or session endpoint is available.
export function SideExample() {
	const [mode, setMode] = useState(null);
	const [draft, setDraft] = useState("");
	const opener = useRef(null);
	const [viewport, setViewport] = useState(null);
	const context = useRef(null);
	const reader = useLessonReader("side",null,viewport,context);
	const state = {
		mode, anchor: {kind:"element",element:opener.current}, threadId:"side-fixture",segmentId:"momentum",
		messages: [
			{id:"question",role:"user",text:"Could both speeds change?",quotes:["The total stays fixed."]},
			{id:"reply",role:"assistant",text:"Yes. Compare the **changes** in the two momenta. If one is $+2$ and the other is $-2$ in kg·m/s, their sum is zero."},
		], answering:false, streamText:"",
	};
	const handlers = {state, draft, onDraftChange:setDraft, onAsk:async()=>{window.calls.sends++;return false;},
		onClose:()=>setMode(null), onExpand:()=>setMode("panel"), onFloat:()=>setMode("popover"),
		dictation:{active:false,phase:"idle",blocked:false,toggle:()=>window.calls.starts++,finish:async()=>{}}};
	return <div data-session-surface="" data-reading-view={reader.reading || undefined} className="flex h-dvh min-w-0">
		<div className="flex min-w-0 flex-1 flex-col">
			<TopBar sidebarToggle={false}>
				<span className="flex-1 truncate font-title" data-plugin-chrome-title="">Momentum and impulse</span>
				<ReadingSwitch {...reader}/><PhaseChip phase="teach"/>
			</TopBar>
			<div ref={setViewport} className="min-h-0 flex-1 overflow-y-auto">
				<div className="lh-transcript-column mx-auto px-6 pt-4">
					<div className="lh-source-passage"><MessageResponse>{"## Choose the system\n\nTreat both carts as one system. Each cart’s momentum can change. The total stays fixed."}</MessageResponse></div>
					<SideQuestionLink source="momentum" history onOpen={element=>{opener.current=element;setMode("popover");}}/>
				</div>
			</div>
		</div>
		{mode==="popover" && <SideThreadPopover composer={()=>null} chatId="fixture" {...handlers}/>}
		{mode==="panel" && <div style={{display:"flex",width:"min(400px,60vw)"}}><SideThreadPanel><SideThreadBody {...handlers}/></SideThreadPanel></div>}
	</div>;
}

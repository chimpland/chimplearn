// Only imported by the offline lesson layout check. Use the same sizing hooks
// and nested scroll containers as DockOverlay, with synthetic lesson content.
import { useLayoutEffect, useRef, useState } from "react";
import { useDockHeight } from "../components/dock-height";
import { answerWorkspaceWidth, answerDockWidth } from "../components/question-layout";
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
	useDockHeight({scrollRef,blockRef,viewportRef,bodyRef,shellRef,contentRef,expanded:true,enabled:true,
		mode:kind + (split ? "split":"stack"),onScrollbarInset:skip,onHeight:skip});
	return <main data-session-surface="" style={{height:"100dvh"}}>
		<header className="font-title" style={{height:56,padding:"16px",fontSize:20}}>{practice ? "Motion along a line" : "Momentum and impulse"}</header>
		<div ref={scrollRef} style={{height:"calc(100dvh - 56px)",position:"relative"}}>
			<div ref={blockRef} style={{position:"absolute",inset:"auto 0 0",paddingBottom:"1.25rem"}}>
				<div data-answer-workspace={split ? "" : undefined} className="mx-auto w-full max-w-[46rem] px-4"
					style={{maxWidth:split ?? answerDockWidth(rem,width-rem,null) ?? undefined}}>
					<div data-dock-viewport="" ref={viewportRef}>
						<div ref={bodyRef}>
							{!practice && <ReadingThinkingField value={notes} onChange={edit} revision={0} claim={false}/>}
							<div ref={shellRef} data-attachment-composer="" className="overflow-hidden rounded-2xl border bg-card shadow-lg">
								<div className="flow-root" ref={contentRef}>
									{practice ? <PracticeDock problemCallId={kind} input={{statement}} expanded onExpand={skip} onSubmit={submit}/>
										: <QuestionDock toolName={kind==="parts" ? "explain" : "quiz"} toolCallId={kind} phase="teach"
											input={kind==="parts" ? frq : kind==="reason" ? longer : quiz} splitWorkspace={!!split} expanded onExpand={skip} onSubmit={submit}/>}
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

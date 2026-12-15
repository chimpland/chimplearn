"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Mic, PencilLine } from "lucide-react";
import { formatVoiceWork, motionAt, type QuestionAnswerData } from "@/src/core";
import { AnsweredCard } from "./answered-card";
import { PathText } from "./file-path-chip";
import { ReadingSwitch, useLessonReader } from "./lesson-reader";
import { BananaCart } from "./sample-art";
import { SampleRun } from "./sample-run";
import { sampleSession } from "./sample-session";
import { useAppearance } from "./settings/appearance";
import { Illustration } from "./study/study-art";
import { activities } from "./study/navigation";
import { starter } from "./study/data";
import { TopBar } from "./top-bar";
import { MotionLink, VoiceNotebook } from "./voice-notebook";

function Getaway() {
	return <svg className="sample-cart" viewBox="0 0 330 178" aria-hidden="true" fill="none" strokeLinejoin="round" strokeLinecap="round">
		<path d="M24 139Q32 81 90 79C106 6 209 0 240 80Q310 47 315 138Z" fill="var(--sample-sky)"/>
		<circle cx="245" cy="48" r="25" fill="#ffbf58"/>
		<path d="M24 139Q73 75 164 115Q249 70 315 138Z" fill="#70ac92"/>
		<path d="M23 139Q68 91 129 131Q234 88 316 138Z" fill="#397968"/>
		<g stroke="#44342b" strokeWidth="3">
			<path d="M9 139Q148 137 322 139m-245 9h198m-163 8h46m44-1h16" stroke="currentColor" opacity=".52"/>
			<g transform="rotate(-4 175 108)"><BananaCart/></g>
			<path d="m48 85 23-2m-40 19 36-4m-16 17 26-2m58-74 4-10m-13 0-2-9m147 50 12-3m-13 12 7 3" stroke="currentColor" strokeWidth="2.4"/>
		</g>
	</svg>;
}

function Row({ note, children }: { note?: ReactNode; children: ReactNode }) {
	return <div className="sample-row"><div>{children}</div>
		{note && <aside className="sample-pointer">
			<svg viewBox="0 0 66 37" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M63 28C44 36 37 5 49 9C62 14 29 31 5 8M15 7 4 7 7 18"/>
			</svg>
			<span>{note}</span>
		</aside>}
	</div>;
}

function Label({ children }: {children: ReactNode}) {
	return <p className="sample-label">{children}</p>;
}

function Said({ children }: { children: ReactNode }) {
	return <p className="sample-said"><Mic size={15} aria-hidden/><span><span className="sr-only">Spoken example </span>{children}</span></p>;
}

function Feedback({ children }: {children: ReactNode}) {
	return <div className="sample-reply"><Label>Tutor</Label>{children}</div>;
}

// Fictional, completed answers use the same disclosure, lettering, confidence
// and feedback components as the transcript. Nothing goes to the chat store.
const steady: QuestionAnswerData = {
	kind: "quiz", tool: "quiz", questionType: "check",
	questionText: "The cart holds steady at 6 m/s to the right. Which way is it accelerating?",
	options: [{index: 1, label: "Right"}, {index: 2, label: "Left"}, {index: 3, label: "Neither. Its acceleration is zero."}],
	optionOrder: {A: 1, B: 2, C: 3},
	answers: [{index: 1, label: "Right", value: "Right"}], correctIndices: [3],
	correct: false, dontKnow: false, confidence: 95,
	explanation: "You found the direction of the velocity. Compare two readings a second apart. Both are 6 m/s right. Their difference is zero, so the acceleration is zero. The banana still travels six metres.",
	answeredAt: "2026-01-01T12:00:00Z",
};
const braking: QuestionAnswerData = {
	kind: "quiz", tool: "quiz", questionType: "check",
	questionText: "The cart is still rolling right but slowing down. What’s true? Select all that apply.",
	options: [{index: 1, label: "Velocity points right."}, {index: 2, label: "Acceleration is zero."}, {index: 3, label: "Acceleration points left."}],
	optionOrder: {A: 1, B: 2, C: 3},
	answers: [{index: 1, label: "Velocity points right.", value: "Right"}, {index: 3, label: "Acceleration points left.", value: "Left"}],
	correctIndices: [1, 3], correct: true, dontKnow: false,
	thinking: "Right is positive. Each new velocity is smaller, so the change is negative.",
	explanation: "The velocity is positive and decreasing. Acceleration points left even while the cart rolls right.",
	answeredAt: "2026-01-01T12:01:00Z",
};

function Paper({ work, onGraph }: {work: ReturnType<typeof formatVoiceWork>; onGraph?: () => void}) {
	const [closed, setClosed] = useState(false);
	const [location, locate] = useState<{ line: number }>();
	return <div className="sample-paper voice-field">
		<VoiceNotebook work={work} value="" partial="" empty="" location={location}
			onLocate={line => locate({line})} valuesClosed={closed} onToggleValues={() => setClosed(!closed)}/>
		{onGraph && work.motion && <MotionLink motion={work.motion} label="Graph this launch" onOpen={onGraph}/>}
	</div>;
}

const sprint = formatVoiceWork(["Initial velocity is zero meters per second", "Final velocity is six meters per second", "Time is three seconds", "Calculate acceleration"]);
const push = formatVoiceWork(["Mass is five hundred grams", "Acceleration is two meters per second squared"]);
const shortcut = formatVoiceWork(["Five times thirty-two", "Distance of one equals this", "Distance one divided by four"]);
const velocity = formatVoiceWork(["Velocity as a function of time equals two times t", "What is v of three?"]);
const balloon = starter.find(card => card.id === "local:sky:wind")!;
const drift = formatVoiceWork(["Final velocity of B equals three i hat plus four j hat", "Square root of open bracket three squared plus four squared close bracket"]);

function Sketch() {
	const run = sprint.motion;
	if (!run || "warning" in run) return null;
	const end = motionAt(run, run.duration);
	const doubled = motionAt({...run, acceleration: 2 * run.acceleration}, run.duration);
	return <figure className="sample-plot">
		<svg viewBox="0 0 244 126" aria-hidden="true" stroke="currentColor" fill="none">
			<path d="M30 11V99H218M30 21H193M30 60H193" strokeDasharray="3 4" opacity=".44"/>
			<path d="M30 11V99H218M193 20V99" opacity=".5"/>
			<path d="M30 99 193 60V99Z" fill="currentColor" stroke="none" opacity=".15"/>
			<path d="M30 99 193 60" strokeWidth="3"/>
			<path d="M30 99 193 21" strokeWidth="2.5" strokeDasharray="6 4"/>
			<g fill="currentColor" stroke="none" fontSize="12">
				<text x="13" y="103">0</text><text x="13" y="64">{end.velocity}</text><text x="5" y="25">{doubled.velocity}</text>
				<text x="38" y="14">m/s</text><text x="184" y="118">{run.duration} s</text>
			</g>
		</svg>
		<figcaption>After {run.duration} s, the solid line reaches {end.velocity} m/s. With twice the acceleration, the dashed line reaches {doubled.velocity} m/s. The area under it doubles too, from {end.displacement} m to {doubled.displacement} m.</figcaption>
	</figure>;
}

function StudyExamples() {
	const examples = [
		<> <strong>What’s worth revisiting?</strong> One very confident miss on acceleration. The map compares confidence with results. A single question is thin evidence.</>,
		<> <strong>Coasting straight at constant speed again?</strong> Zero acceleration. A confident miss can come back early in review. A hint, a reveal and a clean answer count differently.</>,
		<> <strong>Pip asks, “What actually changed?”</strong> My first take was “the cart moved.” Better take, after “your turn” — “It gained 2 m/s each second.” Pip is now explaining this to a pear.</>,
		<> <strong>“What if acceleration doubles?”</strong> Back on the first three seconds of our trip, compare the two velocity graphs. “Insert comparison result” copies the dashed reading.<Sketch/></>,
		<> <strong>After releasing a sliding crate, which way is the net force?</strong> In the default forces lab the crate slides right. Friction pulls left. Predict, then reveal. There are also puck, spring and collision experiments.</>,
		<> <strong>{balloon.question}</strong> <PathText text={balloon.explanation}/> This is one of the built-in balloon questions. No model needed.</>,
		<> <strong>“Quiz me on this page.”</strong> From the line “F = ma”, the local quiz can hide the right side. Answer “ma”. Use typed notes or turn on the camera for a local scan. Check the text before choosing to share any with a model.</>,
		<> <strong>“Gamify circular motion.”</strong> One possible card asks if a cart turning at a steady speed accelerates. Yes, its direction changes. The Strong model writes the cards and answer key. Check them against your notes.</>,
	];
	return <ol className="sample-activities">
		{activities.map((activity, i) => <li key={activity.label}>
			<Illustration kind={"local" in activity ? "offline" : activity.view}/>
			<div><h3>{i + 1}. {activity.label}</h3>{examples[i]}</div>
		</li>)}
	</ol>;
}

const stops = ["First guess", "Notebook", "Practice", "Study room"];

// Render in the regular app frame without mounting a recorder, composer or
// tutor. Navigation away is ordinary session navigation, including on Mac.
export function SampleLesson() {
	const [book, setBook] = useState<HTMLElement | null>(null);
	const [chapter, setChapter] = useState(0);
	const [notes, setNotes] = useState(true);
	const context = useRef(null);
	const { appearance } = useAppearance();
	const reader = useLessonReader(sampleSession.id, appearance.transcriptMaxWidth, book, context);
	useEffect(() => {
		if (!book) return;
		const headings = Array.from(book.querySelectorAll<HTMLElement>("[data-sample-stop]"));
		function track() {
			if (!book) return;
			const edge = book.getBoundingClientRect().top + book.clientHeight * .25;
			setChapter(Math.max(0, headings.findLastIndex(node => node.getBoundingClientRect().top <= edge)));
		}
		track();
		book.addEventListener("scroll", track, {passive: true});
		const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(track);
		resize?.observe(book);
		if (book.firstElementChild) resize?.observe(book.firstElementChild);
		return () => {
			book.removeEventListener("scroll", track);
			resize?.disconnect();
		};
	}, [book]);
	function jump(page?: HTMLElement | null, focus = page) {
		if (!page || !book) return;
		focus?.focus({preventScroll: true});
		const gap = parseFloat(getComputedStyle(page).scrollMarginTop);
		const frame = book.getBoundingClientRect();
		const first = page.getBoundingClientRect().top - frame.top - gap;
		// A large type size can make the whole calculation taller than
		// the page. Keep the returning keyboard focus inside the viewport.
		book.scrollTop += focus && focus !== page ? Math.max(first, focus.getBoundingClientRect().bottom - frame.bottom + gap) : first;
	}
	const launch = () => jump(book?.querySelector<HTMLElement>(".sample-run"));
	function backToWork() {
		const link = book?.querySelector<HTMLButtonElement>(".voice-graph-link");
		jump(link?.closest<HTMLElement>(".sample-paper"), link);
	}
	return <div data-page-frame="" data-notebook-page="" data-session-surface="" data-reading-view={reader.reading || undefined} className="flex h-dvh min-w-0">
		<div className="sample-lesson" data-notes={notes}>
			<TopBar>
				<span className="min-w-0 flex-1 truncate font-title" data-plugin-chrome-title="">{sampleSession.title}</span>
				<button type="button" className="sample-notes lh-no-drag" aria-pressed={notes}
					aria-label="Handwritten notes" title={notes ? "Hide handwritten notes" : "Show handwritten notes"}
					onClick={() => setNotes(!notes)}><PencilLine size={16} aria-hidden/><span>Notes</span></button>
				<ReadingSwitch reading={reader.reading} toggle={reader.toggle}/>
			</TopBar>
			<nav className="sample-top" aria-label="Lesson sections">{stops.map((title,i) =>
				<button type="button" key={title} aria-current={chapter === i ? "location" : undefined}
					onClick={() => jump(book?.querySelectorAll<HTMLElement>("[data-sample-stop]")[i])}>
					<span aria-hidden="true">0{i + 1}</span>{title}
				</button>)}</nav>
			<main className="sample-scroll" ref={setBook} tabIndex={0} aria-label="Completed sample lesson">
				<article>
					<header className="sample-intro" tabIndex={-1} data-sample-stop="">
						<div>
							<Label>Sample lesson &nbsp; / &nbsp; Physics</Label>
							<h1>{sampleSession.title}</h1>
							<p>Pip ordered one banana with same-day delivery. He forgot to specify a stopping point.</p>
						</div>
						<Getaway/>
					</header>
					<div className="sample-key"><BookOpen size={18} aria-hidden/><span>Pip’s work is filled in. Explore without affecting your progress.</span>
						<button type="button" onClick={launch}>
							Try the launch <ArrowRight size={16} aria-hidden/>
						</button></div>

					<Row note="Say what you’re thinking here, even before the question.">
						<p>The cart rolls straight to the right. <strong>Velocity</strong> tells us how fast and which way. <strong>Acceleration</strong> tells us how velocity changes each second.</p>
						<div className="sample-thought">
							<Label>Thinking while reading</Label>
							<p>It’s moving pretty fast. I bet the acceleration points right too. I’m almost sure. Famous last words.</p>
						</div>
					</Row>
					<Row note="“A” just picks it. “Submit A” sends it.">
						<AnsweredCard answer={steady}/>
						<Said>“Submit A with 95 percent confidence.”</Said>
					</Row>
					<Row note="Missed it? Look for a new example that tests just that step.">
						<Feedback><p>One more try, with brakes this time.</p></Feedback>
						<AnsweredCard answer={braking}/>
						<Said>“Submit answers A and C.”</Said>
					</Row>
					<Row note="Ask a side question about a passage without leaving the lesson.">
						<div className="sample-side"><Label>Side question</Label>
							<p><strong>Can it accelerate while stopped?</strong></p>
							<p>Yes. A tossed banana has zero vertical velocity for an instant at the top, but gravity still accelerates it downward.</p>
						</div>
					</Row>

					<h2 className="sample-chapter" tabIndex={-1} data-sample-stop=""><span>02</span>The notebook</h2>
					<Row note="Say “part A” to start a section. “Show question part B” brings that prompt back.">
						<Label>Free response · Show your work</Label>
						<h3>How hard did Pip push to get it moving?</h3>
						<p>Rewind to the launch. The loaded cart has a mass of 500 g. It accelerates uniformly from rest to 6 m/s in 3 seconds on a level, frictionless track.</p>
						<p><strong>(a)</strong> Find the acceleration. <strong>(b)</strong> Find the horizontal push. Include units.</p>
					</Row>
					<Row note="Values remember your givens. Pick one to find the line that set it.">
						<Label>Thinking · Part A</Label>
						<p>I’ll take right as positive and divide the change in velocity by elapsed time. The banana has declined to comment.</p>
						<Said>“Initial velocity is zero meters per second.” “Final velocity is six meters per second.” “Time is three seconds.” “Calculate acceleration.”</Said>
						<Paper work={sprint} onGraph={launch}/>
						<p className="sample-tip">“Change time to two seconds” gives 3 m/s². “Undo” restores 3 seconds and 2 m/s². In your own notebook, select a line number to edit the words behind the math, or use the pencil to see every line.</p>
					</Row>
					<Row note="A suggestion stays out of your answer until you say “include calculation.”">
						<Label>Work · Part B</Label>
						<p>The push is the only horizontal force. I need mass in kilograms. Five hundred grams is half a kilogram.</p>
						<Paper work={push}/>
						<Said>“Include calculation.” Then “submit answer.”</Said>
						<Feedback>
							<p><strong>Both parts check out.</strong> The velocity increases by 2 m/s every second. Multiplying by 0.5 kg gives 1 N to the right. Leaving the mass at 500 and treating it as kilograms would make this a very different banana.</p>
						</Feedback>
					</Row>
					{sprint.motion && !("warning" in sprint.motion) && <Row note="Try two seconds. Double the push. What changes about the distance?">
						<SampleRun run={sprint.motion} onBack={backToWork}/>
					</Row>}
					<Row note="“This” saves the last result. “Distance of one” gives it a subscript.">
						<Label>Scratch work · A shortcut</Label>
						<h3>Five laps of 32 metres, split into four equal legs. How long is each leg?</h3>
						<Said>“Five times thirty-two.” “Distance of one equals this.” “Distance one divided by four.”</Said>
						<Paper work={shortcut}/>
						<p>Each leg is 40 metres. “Show distance one” jumps to its definition. “Back to work” returns to the last line. “Use saved values” brings saved definitions back into that notebook.</p>
					</Row>

					<h2 className="sample-chapter" tabIndex={-1} data-sample-stop=""><span>03</span>Practice without the training wheels</h2>
					<Row note="Type v(3) or say “velocity at three.” Both use the function above.">
						<Label>Practice · Functions</Label>
						<h3>During the launch, velocity in m/s is twice the time in seconds. What’s the reading after 3 seconds?</h3>
						<Said>“Velocity as a function of time equals two times t.” “What is v of three?”</Said>
						<Paper work={velocity}/>
						<p>That’s 6 m/s, matching the cart’s final speed. In a practice lesson, “next problem” moves on when the tutor offers another problem.</p>
					</Row>
					<Row note="Pause mid-equation. The dots mean you can keep going. Say “end equation” when ready.">
						<Label>Transfer · A different kind of delivery</Label>
						<h3>Balloon B flies east at 3 m/s and up at 4 m/s. Speed?</h3>
						<p>I almost added them. East and up are perpendicular, so these are the legs of a right triangle.</p>
						<Said>“Final velocity of B equals three i hat plus four j hat.” “Square root of open bracket … three squared plus four squared … close bracket.”</Said>
						<Paper work={drift}/>
						<p><strong>Answer</strong> &nbsp;5 m/s. The balloon is now offering air delivery.</p>
					</Row>
					<Row note="A model edit changes the draft. You still decide what to send.">
						<div className="sample-thought">
							<Label>Before sending · Check the wording</Label>
							<p>My draft said “the sides are like a corner.”</p>
							<Said>“Edit my work, use the geometry term for a right angle.”</Said>
							<Label>Example model edit · Check this line</Label>
							<p>“The two velocity components are perpendicular.”</p>
						</div>
						<p className="sample-tip">Model edits send your draft and instruction to your Strong model. For a local fix, say “change line two to five meters per second.” Clear, undo and redo work on the open draft.</p>
					</Row>

					<h2 className="sample-chapter" tabIndex={-1} data-sample-stop=""><span>04</span>Study room</h2>
					<Row note="Say “open study room” then “activity six.” Say “back to lesson” before sending work.">
						<p>Eight ways to revisit an idea. Here’s what a round might look like in each one.</p>
					</Row>
					<StudyExamples/>
					<Row note="Find me in Sessions under “The runaway banana.”">
						<div className="sample-outro">
							<Label>Back at the fruit stand</Label>
							<h2>Banana delivered. Brakes ordered.</h2>
							<p>On Home, connect a tutor model for lessons. Choose Learn or Practice. Attach notes with the paperclip or pick material from the knowledge graph for practice.</p>
							<p>Type a topic or choose Start talking (⌘D on Mac). The calculator works without a model. On this Mac uses local speech. Deepgram sends audio to the cloud.</p>
							<Said>“Teach me about friction.” “Start session.” Then “confirm.”</Said>
							<p>Starting a lesson or sending a message by voice asks for confirmation. <strong>“Submit answer” sends a real answer immediately.</strong> Say “literal” first to write the command instead.</p>
							<p className="sample-tip">“Reading view” narrows the text. “Next section” moves between tutor headings. “Show commands” lists local shortcuts. “Pause” keeps the mic listening for “resume”. “Stop listening” turns it off. “Resume last lesson” reopens your latest lesson from Home.</p>
							<Link className="sample-finish" href="/">Back to Home<ArrowRight size={18} aria-hidden/></Link>
						</div>
					</Row>
				</article>
			</main>
		</div>
	</div>;
}

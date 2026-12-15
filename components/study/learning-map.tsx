"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FieldNote, Lake } from "./study-art";
import { ArrowLeft, ArrowRight, CircleHelp, RefreshCw } from "lucide-react";
import { learningMap, refreshTopics, stages, type MapTopic, type Stage } from "./map-engine";
import { mapChallenge } from "./navigation";
import { Review, type ReviewProps } from "./review";
import { formatDurationCompact, MINUTE_MS } from "./review-engine";

type Filter = Stage | "All";
type Props = ReviewProps & {
	challenge?: number;
	unavailable: boolean;
	onRefresh: () => void;
	onLeave: () => void;
	onStartQuest?: () => void;
};

function Terrain({ topics, filter, select }: {
	topics: MapTopic[]; filter: Filter; select: (stage: Filter) => void;
}) {
	function stop(stage: Filter) {
		const count = stage === "All" ? topics.length : topics.filter(t => t.stage === stage).length;
		return <button key={stage} type="button" data-stage={stage} aria-pressed={filter === stage}
			aria-label={`${stage === "Limited" ? "Limited evidence" : stage} · ${count} ${count === 1 ? "topic" : "topics"}`}
			onClick={() => select(filter === stage ? "All" : stage)}>
			<strong>{count}</strong><span>{stage === "Limited" ? "Limited evidence" : stage}</span>
		</button>;
	}
	return <div className="lmap-terrain" role="group" aria-label="Filter topics by evidence">
		<div className="lmap-hills">
			<Lake map/>
			{stages.map(stop)}
		</div>
		<div className="lmap-extra">{stop("Limited")}{stop("All")}</div>
	</div>;
}

function Calibration({ stats, total }: { stats: MapTopic["calibration"]; total: number }) {
	if (!stats) return <p className="study-note">No confidence ratings yet. Rate a lesson answer to compare your confidence with the result.</p>;
	const gap = stats.confidence - stats.accuracy;
	return <section className="lmap-calibration" aria-label="Lesson calibration">
		<h3>Recent checks <small>{stats.count} of {total} rated</small></h3>
		<div>Confidence <span><i style={{width: stats.confidence + "%"}}/></span>{stats.confidence}%</div>
		<div>Correct <span><i style={{width: stats.accuracy + "%"}}/></span>{stats.accuracy}%</div>
		<p>{stats.count < 5 ? "Few ratings so far. Treat this as a first look." :
			!gap ? "The two averages match to the nearest percent." :
			`Confidence was ${Math.abs(gap)} ${Math.abs(gap) === 1 ? "point" : "points"} ${gap > 0 ? "above" : "below"} accuracy.`}
			{" "}Only recorded ratings count. The slider starts at 50% and saves that value if left unchanged.</p>
	</section>;
}

function readiness(topic: MapTopic, now: number) {
	if (topic.due) return topic.due + " ready";
	return topic.nextDue ? "Due in " + formatDurationCompact(topic.nextDue - now) : "Early practice";
}

function TopicRow({ topic, now, start }: { topic: MapTopic; now: number; start: () => void }) {
	const { stage, calibration, misses, confidentMiss, cards, number } = topic;
	return (
		<button type="button" className="lmap-topic" data-topic-number={number} data-stage={stage} onClick={start}>
			<span className="lmap-topic-title"><b>{number}</b><strong>{topic.label}</strong><ArrowRight size={16} aria-hidden="true"/></span>
			{topic.lesson && <small>{topic.lesson}</small>}
			<span className="lmap-cta">Challenge topic {number}{!topic.due && " · Practice early"}</span>
			<span className="lmap-stats">
				<b>{stage === "Limited" ? "One question" : stage}</b>
				{misses > 0 && <span>· {misses} {misses === 1 ? "miss" : "misses"}</span>}
				<span>· {readiness(topic, now)}</span>
			</span>
			<small>{topic.lessonHits}/{cards.length} right in lesson · {topic.reviewed ?
				`${topic.reviewHits}/${topic.reviewed} in review` : "No reviews yet"}</small>
			{calibration && !confidentMiss &&
				<small>{calibration.confidence}% confidence · {calibration.correct}/{calibration.count} rated answers right</small>}
			{confidentMiss > 0 && <small className="lmap-miss">Missed at {Math.round(confidentMiss * 100)}% confidence</small>}
		</button>
	);
}

const instructions = "Say “challenge topic one”, “show revisit” or “show all”.";
function pick(topic: MapTopic) {
	return {id: topic.id, stage: topic.stage, misses: topic.misses};
}

export function LearningMap({ cards, records, onGrade, challenge, command, unavailable, onRefresh, onLeave, onStartQuest }: Props) {
	// Keep spoken numbers stable until the evidence changes or the learner
	// refreshes. Pin the chosen group by identity, even as grades reorder it.
	const snapshot = useMemo(() => {
		const now = Date.now();
		return { ...learningMap(cards, records, now), now };
	}, [cards, records]);
	const [clock, setClock] = useState(0);
	const map = useMemo(() => clock <= snapshot.now ? snapshot : {
		...snapshot, now: clock, topics: refreshTopics(snapshot.topics, records, clock),
	}, [clock, snapshot, records]);
	useEffect(() => {
		const due = Math.min(...map.topics.map(t => t.nextDue ?? Infinity));
		if (!Number.isFinite(due)) return;
		const update = () => setClock(Date.now());
		const timer = setTimeout(update, Math.max(1, Math.min(due - Date.now(), MINUTE_MS)));
		document.addEventListener("visibilitychange", update);
		window.addEventListener("pageshow", update);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", update);
			window.removeEventListener("pageshow", update);
		};
	}, [map]);
	const {topics} = map;
	const initial = challenge !== undefined ? topics[challenge - 1] : undefined;
	const [focus, setFocus] = useState(() => initial ? pick(initial) : null);
	const [filter, setFilter] = useState<Filter>("All");
	const [help, setHelp] = useState(false);
	const [notice, setNotice] = useState(challenge !== undefined && !initial ? "Choose a topic number shown below." : "");
	const top = useRef<HTMLDivElement>(null);
	const last = useRef(0);
	const returning = useRef<string | null>(null);
	const active = topics.find(t => t.id === focus?.id);
	const visible = filter === "All" ? topics : topics.filter(t => t.stage === filter);
	// A newly due miss takes the suggestion slot without commandeering
	// another topic's number while the learner is looking at the map.
	const first = visible.find(topic=>topic.dueMisses > 0) ?? visible[0];
	const others = visible.filter(topic=>topic !== first);

	function start(topic: MapTopic) {
		setNotice("");
		setFocus(pick(topic));
	}
	function show(stage: Filter) {
		returning.current = focus?.id ?? null;
		setFilter(stage);
		setFocus(null);
		setNotice("");
	}
	useLayoutEffect(() => {
		const body = top.current?.closest(".study-body");
		if (body) body.scrollTop = 0;
		if (focus || !returning.current) return;
		// The topic may have changed position or moved to a new stage.
		const topic = topics.find(row=>row.id === returning.current);
		returning.current = null;
		const button = top.current?.querySelector<HTMLButtonElement>('[data-topic-number="'+topic?.number+'"]');
		button?.focus({preventScroll:true});
		button?.scrollIntoView?.({block:"nearest"});
	}, [focus, filter]);

	const words = command?.text.trim().toLowerCase().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
	const back = /^(?:back to|return to|show) (?:the |my )?map$/.test(words);
	useEffect(() => {
		if (!command || last.current === command.id) return;
		last.current = command.id;
		if (back) return show("All");
		if (active) return;
		const stage = [...stages, "Limited", "All"] as const;
		// Keep the original voice shortcuts available after renaming the filters.
		const aliases = ["fragile", "building", "steady", "mastered", "limited evidence"];
		const filterName = /^show (.+?)(?: topics)?$/.exec(words)?.[1];
		const requested = filterName && stage.find((name,i) => filterName === name.toLowerCase() || filterName === aliases[i]);
		if (requested) return show(requested);
		if (words === "how it works" || words === "show evidence") return setHelp(true);
		if (words === "hide evidence") return setHelp(false);
		const number = mapChallenge(words);
		if (number === undefined) return setNotice(instructions);
		const topic = /\bweakest\b/.test(words) ? topics.find(t=>t.dueMisses > 0) ?? topics[0] : topics[number - 1];
		if (topic) start(topic);
		else setNotice(`Choose a topic from 1 to ${topics.length}.`);
	}, [command, words, back, active, topics]);

	if (unavailable || !topics.length) return <section className="lmap-empty">
		<FieldNote kind="map" title={unavailable ? "Lessons unavailable" : "Start with a lesson check"}>
			{unavailable ? "Say “refresh map” to try loading your lessons again." :
				"Answer a quiz or probe, then say “show my learning map”. The first question puts a topic on the map."}
		</FieldNote>
		<div className="study-row">
			{onStartQuest && <button type="button" className="study-primary" onClick={onStartQuest}>Start the offline quest</button>}
			<button type="button" className="study-secondary" onClick={onRefresh}>Refresh map</button>
			<button type="button" className="study-secondary" onClick={onLeave}>Back to lesson</button>
		</div>
	</section>;

	if (active && focus) return <div ref={top} className="lmap-round">
		<div className="lmap-round-heading">
			<button type="button" onClick={() => show("All")}><ArrowLeft size={15}/> Back to map</button>
			<strong>{active.label}</strong>
			<p role="status" data-stage={active.stage}>
				{focus.stage !== active.stage && <>{focus.stage} → </>}{active.stage}
				{" · "}{focus.misses !== active.misses && <>{focus.misses} → </>}{active.misses} to revisit
			</p>
		</div>
		<Review key={active.id} cards={active.cards} records={records} onGrade={onGrade} practiceEarly command={back ? null : command}/>
	</div>;

	return <div className="lmap" ref={top}>
		<Terrain topics={topics} filter={filter} select={show}/>
		<div className="lmap-tools">
			<button type="button" aria-expanded={help} onClick={() => setHelp(!help)}><CircleHelp size={15}/>How it works</button>
			<button type="button" onClick={onRefresh}><RefreshCw size={14}/>Refresh map</button>
		</div>
		{help && <div className="lmap-guide">
			<p>Each card counts once. Its last review replaces its lesson result for the map. A miss or reveal still needs work.</p>
			<p>One prompt gives limited evidence. With more than one, Revisit means a miss remains. Pending means every latest answer was right, with at least one card still to review.</p>
			<p>Reviewed means a successful review on every card. This includes hints and retries. Repeated also requires a scheduled success on every card at least a day after the original check, with none due now.</p>
			<p>These counts describe recent cards. Try a new problem to see whether the idea transfers. Say “show reviewed”, “show limited” or “show all”.</p>
		</div>}
		<section className="lmap-pick" aria-label="Suggested challenge">
			<p className="study-note" role="status">{notice || (first ?
				`Say “challenge topic ${first.number}” to start.` : "No topics here yet. Say “show all”.")}</p>
			{!first && <button type="button" className="study-secondary" onClick={()=>show("All")}>Show all topics</button>}
			{first && <TopicRow topic={first} now={map.now} start={() => start(first)}/>}
		</section>
		<Calibration stats={map.calibration} total={map.attempts}/>
		{!!others.length && <>
			<h3>{filter === "All" ? "More topics" : `More ${filter.toLowerCase()} topics`}</h3>
			<ul className="lmap-list">
				{others.map(topic => <li key={topic.id}><TopicRow topic={topic} now={map.now} start={() => start(topic)}/></li>)}
			</ul>
		</>}
		<p className="study-note">Based on up to 250 completed checks from 40 recent lessons. Untagged questions stay together under their lesson title. Challenges run locally.</p>
	</div>;
}

import { dayStamp, initialProgress, updateProgress, validProgress } from "../../electron/study-ledger.cjs";
import type { TeachBackRequest } from "@/src/core";
import type { ReviewCard, ReviewRecord } from "./review-engine";
import type { RecallCard } from "./page-work";

export {dayStamp};
export type Progress = { xp:number; days:Record<string,number>; badges:string[]; records: Record<string,ReviewRecord> };
export type Award = {id:string; points:number; record?:ReviewRecord};
export const blankProgress = (): Progress => initialProgress();

export async function progress(event?:Award): Promise<Progress> {
	const bridge = window.lhVoice?.studyProgress;
	if (bridge) {
		const result = await bridge(event);
		if (!validProgress(result)) throw Error("Could not access local study progress.");
		return result as Progress;
	}
	const key = "chimplearn.study.v1";
	const stored = localStorage.getItem(key);
	const before = stored ? JSON.parse(stored) : blankProgress();
	if (!validProgress(before)) throw Error("Could not read saved progress.");
	const result = event ? updateProgress(before, event) : before;
	if (!validProgress(result)) throw Error("Could not save progress.");
	if (event) localStorage.setItem(key, JSON.stringify(result));
	return result;
}

export function studyStreak(days:Progress["days"], now:Date) {
	const cursor = new Date(now);
	if (!(dayStamp(cursor) in days)) cursor.setDate(cursor.getDate() - 1);
	let streak = 0;
	while (dayStamp(cursor) in days) {
		streak++;
		cursor.setDate(cursor.getDate() - 1);
	}
	return streak;
}

export async function askGuide(request: {kind:"quest"|"coach"|"page-quiz"; text:string} | TeachBackRequest, signal:AbortSignal) {
	const response = await fetch("/api/study", {
		method:"POST", headers:{"content-type":"application/json","x-chimplearn-guide":"1"},
		body:JSON.stringify(request), signal, cache:"no-store",
	});
	const body = await response.json() as {cards?:ReviewCard[];quiz?:RecallCard[];hint?:string;question?:string;error?:string};
	if (!response.ok) throw Error(response.status === 503 ? "Connect your Strong model in Settings or try the offline quest." :
		(response.status === 504 ? "The tutor timed out. Try again." : body.error || "The tutor couldn’t help this time."));
	return body;
}

export const starter: ReviewCard[] = [
	{
		id:"local:sky:rise", question:"A weather balloon climbs at a steady 4 m/s. How far does it rise in the next 15 seconds?",
		options:["3.75 m", "19 m", "60 m", "225 m"], correct:[2],
		explanation:"At constant speed, distance is the area under a speed–time graph. Here that’s $4\\times15=60$ metres.",
	},
	{
		id:"local:sky:wind", question:"The balloon is now drifting east at 3 m/s while climbing at 4 m/s. What speed would a stationary observer measure?",
		options:["5 m/s", "7 m/s", "1 m/s", "12 m/s"], correct:[0],
		explanation:"East and up are perpendicular. The speed is the hypotenuse, $\\sqrt{3^2+4^2}=5$ m/s.",
	},
	{
		id:"local:sky:gust", question:"A balloon climbs steadily at 4 m/s. A gust increases its eastward speed from 3 to 9 m/s in 2 seconds. Which way does the average acceleration point?",
		options:["Up", "East and up", "Down", "East"], correct:[3],
		explanation:"Only the horizontal velocity changes. Average acceleration is $(9-3)/2=3$ m/s² east. Velocity can point diagonally while acceleration is horizontal.",
	},
].map(item => ({...item,lesson:"Weather balloon", attemptedAt:0, correctBefore:false, selected:[]}));

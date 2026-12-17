import { motionAt, type MotionTrace } from "@/src/core";

export type MotionExample = MotionTrace & { kind: "motion" };
export type LineExample = { kind: "line"; slope: number; intercept: number };
type Example = MotionExample | LineExample;

// This is data for two local drawings. No expression evaluation, markup,
// network or access to the learner's notebook. Keep the scales readable.
export function parseExample(source: string): Example | null {
	if (source.length > 512) return null;
	let data: unknown;
	try { data = JSON.parse(source); } catch { return null; }
	if (!data || typeof data !== "object" || Array.isArray(data)) return null;
	const { kind, initial, acceleration, duration, slope, intercept } = data as Record<string, unknown>;
	const number = (n: unknown): n is number =>
		typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1000 && (n === 0 || Math.abs(n) >= .001);
	const count = Object.keys(data).length;
	if (kind === "motion" && count === 4 && number(initial) && number(acceleration) && number(duration) && duration > 0)
		return { kind, initial, acceleration, duration };
	if (kind === "line" && count === 3 && number(slope) && number(intercept))
		return { kind, slope, intercept };
	return null;
}

export function motionTrack(run: MotionTrace) {
	const stop = -run.initial / run.acceleration;
	const turn = stop > 0 && stop < run.duration ? stop : null;
	const end = motionAt(run, run.duration).displacement;
	const extreme = turn === null ? 0 : motionAt(run, turn).displacement;
	const min = Math.min(0, end, extreme), max = Math.max(0, end, extreme);
	return { turn, min, max, percent: (x: number) => min === max ? 50 : 100 * (x - min) / (max - min) };
}

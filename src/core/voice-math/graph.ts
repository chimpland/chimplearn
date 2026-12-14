import { DIM_ACCEL, DIM_TIME, DIM_VELOCITY, sameDimension } from "./units.ts";
import type { Quantity } from "./types.ts";

export type MotionTrace = {initial:number; acceleration:number; duration:number};
export type MotionGraph = MotionTrace | {warning:string};

// Graph an explicitly stated 1D model, never a guessed initial speed or
// target, and never parse a rounded display string back into a quantity.
export function motionGraph(values:ReadonlyMap<string,Quantity>):MotionGraph|undefined {
	const start = values.get("v_i");
	const finish = values.get("v_f");
	const time = values.get("Delta_t") ?? values.get("t");
	const accel = values.get("a");
	if (!time || [start,finish,accel].filter(Boolean).length<2) return;
	if (!sameDimension(time.dim,DIM_TIME) || (start && !sameDimension(start.dim,DIM_VELOCITY)) ||
		(finish && !sameDimension(finish.dim,DIM_VELOCITY)) || (accel && !sameDimension(accel.dim,DIM_ACCEL))) {
		return {warning:"Include units for velocity, acceleration and time before graphing."};
	}
	const duration = time.siValue;
	if (duration <= 0) return {warning:"Use a positive time interval to graph the motion."};
	const initial = start?.siValue ?? finish!.siValue - duration * accel!.siValue;
	const acceleration = accel?.siValue ?? (finish!.siValue-initial)/duration;
	const finalSpeed = initial + acceleration*duration;
	if (![duration,initial,acceleration,finalSpeed,duration*initial,acceleration*duration*duration].every(n=>Number.isFinite(n) && Math.abs(n)<1e15)) {
		return {warning:"These values are outside the graph’s range."};
	}
	if (finish && Math.abs(finalSpeed-finish.siValue)>1e-6*Math.max(1,Math.abs(finalSpeed),Math.abs(finish.siValue))) {
		return {warning:"The final velocity doesn’t agree with the given acceleration and time. Check the values before graphing."};
	}
	return {initial,acceleration,duration};
}

export function motionAt(run:MotionTrace, time:number) {
	const t = Math.min(run.duration,Math.max(0,time));
	// Do not turn floating point cancellation into a reversal. Scale by
	// the terms being added so genuinely tiny velocities remain visible.
	const sum = (a:number,b:number) => Math.abs(a+b) <= 4*Number.EPSILON*(Math.abs(a)+Math.abs(b)) ? 0 : a+b;
	return {time:t,velocity:sum(run.initial,run.acceleration*t), displacement:t*sum(run.initial,.5*run.acceleration*t)};
}

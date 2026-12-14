import { formatVoiceWork } from "@/src/core";

// The camera session keeps only small luminance grids between readings.
export function sampleFrame(video:HTMLVideoElement) {
	const canvas = document.createElement("canvas");
	canvas.width = 64;
	canvas.height = 48;
	// Keep the same downsampling path before and after JPEG capture.
	// Switching canvas backends can make stationary ink look like motion.
	const ctx = canvas.getContext("2d",{willReadFrequently:true});
	if (!ctx) throw Error("Camera preview unavailable.");
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
	const rgba = ctx.getImageData(0,0,canvas.width,canvas.height).data;
	return Uint8Array.from({length:rgba.length/4}, (_,i) =>
		Math.round(rgba[i*4]! * .3 + rgba[i*4+1]! * .59 + rgba[i*4+2]! * .11));
}

export function change(a:Uint8Array,b:Uint8Array|null) {
	if (!b || b.length !== a.length || !a.length) return Infinity;
	let sum = 0;
	for (let i=0; i<a.length; i++) sum += Math.abs(a[i]! - b[i]!);
	return sum / a.length;
}

// A hand or a few new strokes can move while the rest of the sheet
// stays perfectly still. Also compare to the start of the hold, so a
// slow drift cannot pass as a series of tiny frame-to-frame changes.
export function sameFrame(a:Uint8Array, b:Uint8Array|null, strict=false) {
	if (!b || change(a,b) > (strict ? 2.5 : 4.5)) return false;
	let changed = 0;
	for (let i=0; i<a.length; i++) {
		if (Math.abs(a[i]! - b[i]!) >= 18) changed++;
	}
	return changed < a.length * (strict ? .002 : .009);
}

export type Hold = {anchor:Uint8Array; previous:Uint8Array; count:number};
export function measureHold(frame:Uint8Array, hold:Hold|null) {
	let min = 255, max = 0, total = 0;
	for (const value of frame) {
		min = Math.min(min, value);
		max = Math.max(max, value);
		total += value;
	}
	if (!frame.length || total < 36 * frame.length) return {hold:null, note:"Too dark. Add light or remove shadows."};
	if (max - min < 12) return {hold:null, note:"Little contrast. Check glare or move the paper closer."};
	const steady = hold && sameFrame(frame, hold.previous) && sameFrame(frame, hold.anchor);
	const count = steady ? Math.min(3, hold.count+1) : 1;
	return {
		hold:{anchor:steady ? hold.anchor : frame, previous:frame, count},
		note:count < 3 ? "Hold still · " + count + "/3" : "Steady · 3/3",
	};
}

export async function encodePage(video:HTMLVideoElement) {
	const canvas = document.createElement("canvas");
	const scale = Math.min(1, 1600/Math.max(video.videoWidth,video.videoHeight));
	canvas.width = Math.round(video.videoWidth * scale);
	canvas.height = Math.round(video.videoHeight * scale);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw Error("Camera preview unavailable.");
	ctx.drawImage(video,0,0,canvas.width,canvas.height);
	const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.89));
	canvas.width = canvas.height = 0;
	if (!blob || blob.size > 3*1024*1024) throw Error("Move the page closer and scan again.");
	return new Uint8Array(await blob.arrayBuffer());
}

export type PageLine = {text:string; score?:number};
export type Reading = {lines:PageLine[]; average?:number; limited?:boolean};
export const minConfidence = .65;
export const pageLimit = 4000;
export function cleanLine(line:string) {
	return line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu," ").trim();
}

export function pageReading(page:{lines:readonly string[]; confidence:number; lineConfidence?:number[]}):Reading {
	const lines:PageLine[] = [];
	let size = 0;
	for (const [i,raw] of page.lines.entries()) {
		const text = cleanLine(raw);
		if (!text) continue;
		// Never silently cut a sign, unit or exponent off a calculation.
		size += text.length + (lines.length ? 1 : 0);
		if (lines.length === 36 || text.length > 400 || size > pageLimit) {
			return {lines, limited:true};
		}
		lines.push({text, score:page.lineConfidence?.[i]});
	}
	return {lines, average:page.confidence};
}

export function cleanPage(lines:readonly string[]) {
	return pageReading({lines, confidence:0}).lines.map(line=>line.text).join("\n");
}

export function canSendLive(page:Reading) {
	return !page.limited && page.lines.length > 0 && (page.average ?? 0) >= minConfidence &&
		page.lines.every(({score})=> score !== undefined && score >= minConfidence && score <= 1);
}

export function pageCue(text:string, confidence:number) {
	if (!text.trim()) return "Center the page and keep it still. Clear print and good light work best.";
	if (confidence < minConfidence) return "A few symbols look uncertain. Check exponents and minus signs, or move the page closer.";
	const last = text.trim().split("\n").at(-1)!;
	try {
		const steps = formatVoiceWork(text.split("\n").slice(-10)).steps;
		const problem = steps.find(step => step.warning && /division by zero|incompatible units|domain/i.test(step.warning));
		if (problem) return problem.warning + ". Which term on the page needs another look?";
	} catch { /* Keep the original OCR visible for ambiguous notation. */ }
	if (/[=≈]\s*$/.test(last)) return "Before filling in the result, predict its sign and units.";
	if (/[=≈]\s*-?\d+(?:\.\d+)?\s*$/.test(last)) return "Is the last number a ratio, or does it need a unit? Trace the units through your equation.";
	if (/(?:m\/s|velocity|distance|acceleration|speed)/i.test(text)) return "Which direction did you choose as positive? Check that each velocity uses the same convention.";
	if (/=/.test(last)) return "Try substituting your last line back into the first equation. Does each side agree?";
	return "Look away from the page for a moment. How would you explain the last step in your own words?";
}

export function cameraError(error:unknown) {
	const name = (error as {name?:string})?.name;
	if (name === "NotAllowedError") return "Camera access is off. Allow Chimplearn under System Settings → Privacy & Security → Camera to use Desk Coach.";
	if (name === "NotFoundError") return "No camera found. Connect a camera and try again.";
	return "The camera couldn’t start. Check whether another app is using it.";
}

// Sparse graphs often have no region names at fit. Place a few short
// captions in screen space, away from discs and previously placed text.
// The index always retains the full label, even when no caption fits.
type Point = { id:string; x:number; y:number; label:string };
type Box = { left:number; top:number; right:number; bottom:number };
const inset = 5;

export function graphCaptions(points: readonly Point[], width:number, height:number, radius:number,
	fontSize:number, measure:(text:string)=>number) {
	const occupied:Box[] = points.map(({x,y})=>({left:x-radius,top:y-radius,right:x+radius,bottom:y+radius}));
	const captions = [];
	for (const point of points) {
		if (point.x<0 || point.x>width || point.y<0 || point.y>height) continue;
		const words = point.label.trim();
		const maxWidth = Math.min(15*fontSize, width-2*inset);
		if (!words || maxWidth<fontSize*2) continue;
		let text = words;
		if (measure(text)>maxWidth) {
			const letters = Array.from(words).slice(0,36);
			while (letters.length && measure(letters.join("")+"…")>maxWidth) letters.pop();
			text = letters.join("").trimEnd()+"…";
		}
		const w = measure(text), h = fontSize*1.3;
		const left = Math.max(inset, Math.min(width-w-inset,point.x-w/2));
		for (const top of [point.y+radius+inset, point.y-radius-inset-h]) {
			if (top < inset || top+h>height-inset || occupied.some(box=>left < box.right+3 &&
				left+w>box.left-3 && top<box.bottom+3 && top+h>box.top-3)) continue;
			occupied.push({left,top,right:left+w,bottom:top+h});
			captions.push({id:point.id,text,x:left+w/2,y:top+h/2});
			break;
		}
	}
	return captions;
}

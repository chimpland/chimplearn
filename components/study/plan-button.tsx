"use client";

import { WaypointsIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { blurAfterPointerClick } from "../focus-hygiene";
import { Hint } from "../ui/hint";

export function PlanButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
	return <Hint label={open ? "Close the plan" : "Open the full plan"} side="bottom">
		<button
			type="button"
			data-testid="plan-chip"
			aria-expanded={open}
			onClick={event => { blurAfterPointerClick(event); onToggle(); }}
			className={cn("lh-no-drag flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium uppercase tracking-wide transition-colors",
				open ? "border-border bg-accent text-foreground" : "border-border/80 text-muted-foreground hover:border-border hover:text-foreground")}
		>
			<WaypointsIcon className="size-3.5 text-primary" aria-hidden />
			Plan
		</button>
	</Hint>;
}

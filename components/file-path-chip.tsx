import React, { Fragment } from "react";
import {
	File,
	FileArchive,
	FileAudio,
	FileCode,
	FileImage,
	FileSpreadsheet,
	FileText,
	FileVideo,
	Folder,
} from "lucide-react";
import katex from "katex";
import { filePathLabel, isDirectoryReference, parseComposerTokens, readContentSpans } from "@/src/core";
import { CitationChip } from "./citation-chip";

function fileIcon(label: string) {
	const extension = label.split(".").at(-1)?.toLowerCase();
	if (/^(png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic)$/.test(extension ?? "")) return FileImage;
	if (/^(mp3|wav|ogg|flac|m4a|aac)$/.test(extension ?? "")) return FileAudio;
	if (/^(mp4|mov|webm|mkv|avi)$/.test(extension ?? "")) return FileVideo;
	if (/^(zip|gz|tar|bz2|xz|7z|rar)$/.test(extension ?? "")) return FileArchive;
	if (/^(csv|tsv|xlsx?|ods)$/.test(extension ?? "")) return FileSpreadsheet;
	if (/^(js|jsx|ts|tsx|py|rb|rs|go|c|cpp|h|java|json|html|css|sh|yaml|yml)$/.test(extension ?? "")) return FileCode;
	if (/^(pdf|txt|md|mdx|rtf|docx?|odt|tex|epub)$/.test(extension ?? "")) return FileText;
	return File;
}

export interface FilePathChipProps {
	path: string;
	/** Editors can make the chip atomic; transcript renderers can omit this. */
	contentEditable?: false;
	className?: string;
}

/** Pure presentation: no links, open actions, HTML injection or path probing. */
export function FilePathChip({ path, contentEditable, className }: FilePathChipProps) {
	const label = filePathLabel(path);
	const Icon = isDirectoryReference(path) ? Folder : fileIcon(label);
	return (
		<span
			role="img"
			aria-label={path}
			title={path}
			contentEditable={contentEditable}
			className={`inline-flex max-w-full items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 align-middle text-sm${className ? ` ${className}` : ""}`}
		>
			<Icon aria-hidden="true" className="size-3.5 shrink-0" />
			<span className="min-w-0 truncate">{label}</span>
		</span>
	);
}

/** Parse math alone. Prose, URLs and HTML remain literal learner text. */
export function LearnerMath({ text }: { text: string }) {
	if (!text.includes("$") && !text.includes("\\(") && !text.includes("\\[")) return text;
	return <>{readContentSpans(text).map((span, index) => {
		if (span.kind !== "math" || !span.body.trim() || span.body.length > 4000) return span.raw;
		try {
			const formula = span.body.includes("\\frac") ? "\\displaystyle " + span.body : span.body;
			const html = katex.renderToString(formula, {
				displayMode: span.display, trust: false, throwOnError: true,
				maxExpand: 250, maxSize: 12, strict: "ignore",
			});
			return <span key={index} className="voice-equation" data-tex={span.body}
				dangerouslySetInnerHTML={{ __html: html }} />;
		} catch { return span.raw; }
	})}</>;
}

/** Preserve quoted file paths and citations alongside learner-authored math. */
export function PathText({ text }: { text: string }) {
	return (
		<>
			{parseComposerTokens(text).map((part) => (
				<Fragment key={part.start}>
					{part.kind === "path" ? <FilePathChip path={part.path} />
						: part.kind === "citation" ? <CitationChip citation={part.citation} variant="transcript" />
						: <LearnerMath text={part.text} />}
				</Fragment>
			))}
		</>
	);
}

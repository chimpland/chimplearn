import type { ModelCatalogEntry } from "@/src/core";
import { prettyModel } from "./usage-format";

export const SLOT_META = {
	strong: { label: "Strong", roster: "The main model for your sessions" },
	cheap: { label: "Cheap", roster: "The assistants that research, build demos, and grade your work" },
	vision: { label: "Vision", roster: "The assistants that draw and read PDFs" },
};

// Preserve compact labels for unique models, adding the distinguishing
// provider wherever a saved choice could otherwise look unchanged.
export function pickerLabel(models: ModelCatalogEntry[] | undefined, provider: string | undefined, id: string) {
	const name = prettyModel(id);
	return provider && models?.some(m => m.provider !== provider && prettyModel(m.id) === name)
		? provider + " · " + name : name;
}

// A model shortcut can originate in a text field, a rich draft or a
// reasoning editor. Keep the selection local to its owner and only restore
// it while the very same nodes and text still exist.
export function rememberPickerField(element: HTMLElement) {
	if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") {
		const input = element as HTMLInputElement | HTMLTextAreaElement;
		if (input.type === "password" || input.selectionStart === null) return;
		const { selectionStart, selectionEnd, selectionDirection, value } = input;
		return () => {
			if (input.value === value && selectionStart !== null && selectionEnd !== null)
				input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? "none");
		};
	}
	if (!element.isContentEditable) return;
	const selection = element.ownerDocument.getSelection();
	if (!selection?.anchorNode || !selection.focusNode) return;
	const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
	if (!element.contains(anchorNode) || !element.contains(focusNode)) return;
	const text = element.textContent;
	return () => {
		if (element.contains(anchorNode) && element.contains(focusNode) && element.textContent === text &&
			anchorOffset <= (anchorNode.nodeValue ?? anchorNode.childNodes).length &&
			focusOffset <= (focusNode.nodeValue ?? focusNode.childNodes).length)
			selection.setBaseAndExtent(anchorNode,anchorOffset,focusNode,focusOffset);
	};
}

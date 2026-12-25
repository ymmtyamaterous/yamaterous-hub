import { z } from "zod";
import type { GalleryItem } from "./gallery";

export const slideshowSelectionKey = "gallery-slideshow-selection";

const selectionSchema = z.object({
	ids: z.array(z.string().min(1)).min(1),
});

export function parseSlideshowSelection(value: string | null): string[] | null {
	if (!value) return null;
	try {
		const parsed = selectionSchema.safeParse(JSON.parse(value));
		return parsed.success ? [...new Set(parsed.data.ids)] : null;
	} catch (error) {
		if (error instanceof SyntaxError) return null;
		throw error;
	}
}

export type SlideLayer = { key: string; url: string; title: string };
export type SlideTransition = {
	shown: SlideLayer | null;
	incoming: SlideLayer | null;
	phase: "loading" | "fading" | "ready" | "error";
};
type SlideAction =
	| { type: "start"; slide: SlideLayer }
	| { type: "loaded" | "failed" | "finished"; key: string };

export function updateSlideTransition(
	state: SlideTransition,
	action: SlideAction,
): SlideTransition {
	if (action.type === "start") {
		if (state.incoming?.key === action.slide.key) return state;
		if (state.shown?.key === action.slide.key)
			return { shown: state.shown, incoming: null, phase: "ready" };
		return { shown: state.shown, incoming: action.slide, phase: "loading" };
	}
	if (state.incoming?.key !== action.key) return state;
	switch (action.type) {
		case "loaded":
			return state.phase === "loading" ? { ...state, phase: "fading" } : state;
		case "failed":
			return { ...state, incoming: null, phase: "error" };
		case "finished":
			return state.phase === "fading"
				? { shown: state.incoming, incoming: null, phase: "ready" }
				: state;
	}
}

export function shuffleGalleryImages(
	items: readonly GalleryItem[],
	previousId?: string,
): GalleryItem[] {
	const result = [...items];
	for (let i = result.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[result[i], result[j]] = [result[j], result[i]];
	}
	if (result.length > 1 && result[0]?.id === previousId) {
		[result[0], result[1]] = [result[1], result[0]];
	}
	return result;
}

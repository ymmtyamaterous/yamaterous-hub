import type { GalleryItem } from "./gallery";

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

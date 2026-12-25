import type { GalleryCategory, GalleryItem } from "./gallery";

export type GallerySort =
	| "newest"
	| "oldest"
	| "title-asc"
	| "title-desc"
	| "size-desc"
	| "size-asc";

export type GalleryVisibility = "all" | "published" | "private";

export function filterGalleryItems(
	items: readonly GalleryItem[],
	options: {
		search: string;
		category: GalleryCategory | "all";
		visibility: GalleryVisibility;
		sort: GallerySort;
	},
): GalleryItem[] {
	const search = options.search.trim().normalize("NFKC").toLocaleLowerCase();
	const result = items.filter(
		(item) =>
			(options.category === "all" || item.category === options.category) &&
			(options.visibility === "all" ||
				item.isPublished === (options.visibility === "published")) &&
			item.title.normalize("NFKC").toLocaleLowerCase().includes(search),
	);
	return result.sort((a, b) => {
		switch (options.sort) {
			case "newest":
				return Date.parse(b.createdAt) - Date.parse(a.createdAt);
			case "oldest":
				return Date.parse(a.createdAt) - Date.parse(b.createdAt);
			case "title-asc":
				return a.title.localeCompare(b.title, "ja", {
					sensitivity: "base",
					numeric: true,
				});
			case "title-desc":
				return b.title.localeCompare(a.title, "ja", {
					sensitivity: "base",
					numeric: true,
				});
			case "size-desc":
				return b.sizeBytes - a.sizeBytes;
			case "size-asc":
				return a.sizeBytes - b.sizeBytes;
			default:
				throw new Error(`Unknown gallery sort: ${options.sort}`);
		}
	});
}

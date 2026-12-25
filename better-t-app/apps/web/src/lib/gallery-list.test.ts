import { describe, expect, test } from "bun:test";
import type { GalleryItem } from "./gallery";
import { filterGalleryItems, type GallerySort } from "./gallery-list";

const items: GalleryItem[] = [
	{
		id: "1",
		title: "猫の絵",
		category: "image",
		sizeBytes: 200,
		thumbnailSizeBytes: 0,
		createdAt: "2025-01-02T00:00:00Z",
		mimeType: "image/png",
		isPublished: false,
	},
	{
		id: "2",
		title: "ＣＡＴ 動画",
		category: "video",
		sizeBytes: 1000,
		thumbnailSizeBytes: 0,
		createdAt: "2025-01-03T00:00:00Z",
		mimeType: "video/mp4",
		isPublished: true,
	},
	{
		id: "3",
		title: "cat 音声",
		category: "audio",
		sizeBytes: 10,
		thumbnailSizeBytes: 0,
		createdAt: "2025-01-01T00:00:00Z",
		mimeType: "audio/mpeg",
		isPublished: false,
	},
];

describe("filterGalleryItems", () => {
	test("タイトル検索と種類を組み合わせ、公開・非公開を対象にする", () => {
		const result = filterGalleryItems(items, {
			search: "  CAT ",
			category: "video",
			visibility: "all",
			sort: "newest",
		});
		expect(result.map((item) => item.id)).toEqual(["2"]);
		expect(
			filterGalleryItems(items, {
				search: "cat",
				category: "all",
				visibility: "all",
				sort: "newest",
			}).map((item) => item.id),
		).toEqual(["2", "3"]);
		expect(
			filterGalleryItems(items, {
				search: "存在しない",
				category: "all",
				visibility: "all",
				sort: "newest",
			}),
		).toEqual([]);
	});

	test("公開状態と検索・種類を組み合わせて絞り込む", () => {
		const filter = (visibility: "all" | "published" | "private") =>
			filterGalleryItems(items, {
				search: "cat",
				category: "all",
				visibility,
				sort: "newest",
			}).map((item) => item.id);
		expect(filter("published")).toEqual(["2"]);
		expect(filter("private")).toEqual(["3"]);
		expect(filter("all")).toEqual(["2", "3"]);
		expect(
			filterGalleryItems(items, {
				search: "",
				category: "video",
				visibility: "private",
				sort: "newest",
			}),
		).toEqual([]);
	});

	test("指定順に並べ替え、元の一覧を変更しない", () => {
		const sorted = (sort: GallerySort) =>
			filterGalleryItems(items, {
				search: "",
				category: "all",
				visibility: "all",
				sort,
			}).map((item) => item.id);
		expect(sorted("newest")).toEqual(["2", "1", "3"]);
		expect(sorted("oldest")).toEqual(["3", "1", "2"]);
		expect(sorted("size-desc")).toEqual(["2", "1", "3"]);
		expect(sorted("size-asc")).toEqual(["3", "1", "2"]);
		expect(sorted("title-desc")).toEqual([...sorted("title-asc")].reverse());
		expect(items.map((item) => item.id)).toEqual(["1", "2", "3"]);
	});
});

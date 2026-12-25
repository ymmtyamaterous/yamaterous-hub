import { describe, expect, mock, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import type { GalleryItem } from "./gallery";
import { shuffleGalleryImages } from "./gallery-slideshow";

mock.module("@better-t-app/env/web", () => ({
	env: { VITE_SERVER_URL: "https://api.example" },
}));
const { GallerySlideshow } = await import("../components/gallery-slideshow");
const { Route } = await import("../routes/admin/gallery");

const items: GalleryItem[] = ["1", "2", "3"].map((id) => ({
	id,
	title: `画像${id}`,
	category: "image",
	mimeType: "image/png",
	sizeBytes: 12345,
	thumbnailSizeBytes: 123,
	isPublished: id !== "2",
	createdAt: "2025-01-01T00:00:00Z",
}));

describe("画像スライドショー", () => {
	test("管理画面は画像だけを開始対象として数え、開始前には画像を読み込まない", () => {
		const client = new QueryClient();
		client.setQueryData(["gallery-manage"], {
			items: [items[0], items[1], { ...items[2], category: "video" }],
			totals: { image: 0, video: 0, audio: 0, text: 0 },
			totalBytes: 0,
			settings: {
				imageLimitBytes: 1,
				videoLimitBytes: 1,
				audioLimitBytes: 1,
				textLimitBytes: 1,
			},
		});
		const AdminGalleryPage = Route.options.component;
		if (!AdminGalleryPage)
			throw new Error("Admin gallery component is missing");
		const html = renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<AdminGalleryPage />
			</QueryClientProvider>,
		);
		expect(html).toContain("公開状態");
		expect(html).toContain("画像スライドショー");
		expect(html).toContain("（2件）");
		expect(html).not.toContain("/api/gallery/1/file");
		expect(html).not.toContain("/api/gallery/1/thumbnail");
	});

	test("元の一覧を変更せず全画像をシャッフルし、周回時の連続表示を避ける", () => {
		const random = spyOn(Math, "random").mockReturnValue(0);
		try {
			const shuffled = shuffleGalleryImages(items);
			expect(shuffled.map((item) => item.id)).toEqual(["2", "3", "1"]);
			expect(items.map((item) => item.id)).toEqual(["1", "2", "3"]);
			const next = shuffleGalleryImages(items, "2");
			expect(next.map((item) => item.id)).toEqual(["3", "2", "1"]);
			expect(shuffleGalleryImages([items[0]], "1")).toEqual([items[0]]);
			expect(shuffleGalleryImages([])).toEqual([]);
		} finally {
			random.mockRestore();
		}
	});

	test("表示方法に応じた画像だけを取得し、無効な間隔を通知する", () => {
		const render = (original: boolean, interval: string) =>
			renderToStaticMarkup(
				<GallerySlideshow
					items={[items[0]]}
					interval={interval}
					onIntervalChange={() => {}}
					original={original}
					onOriginalChange={() => {}}
					onClose={() => {}}
				/>,
			);
		const original = render(true, "5");
		expect(original).toContain("/api/gallery/1/file");
		expect(original).not.toContain("/api/gallery/1/thumbnail");
		const thumbnail = render(false, "0");
		expect(thumbnail).toContain("/api/gallery/1/thumbnail");
		expect(thumbnail).not.toContain("/api/gallery/1/file");
		expect(thumbnail).toContain("1〜3600秒の整数");
	});
});

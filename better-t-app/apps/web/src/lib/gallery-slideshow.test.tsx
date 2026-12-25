import { describe, expect, mock, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import type { GalleryItem } from "./gallery";
import {
	parseSlideshowSelection,
	type SlideTransition,
	shuffleGalleryImages,
	updateSlideTransition,
} from "./gallery-slideshow";

mock.module("@better-t-app/env/web", () => ({
	env: { VITE_SERVER_URL: "https://api.example" },
}));
const { GallerySlideshow } = await import("../components/gallery-slideshow");
const { Route } = await import("../routes/admin/gallery");
const { Route: SlideshowRoute } = await import("../routes/admin/slideshow");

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
		expect(html).toContain("画像スライドショーを別タブで開く");
		expect(html).toContain("（2件）");
		expect(html).not.toContain("/api/gallery/1/file");
		expect(html).not.toContain("/api/gallery/1/thumbnail");
	});

	test("別タブに引き継ぐ対象を検証する", () => {
		expect(parseSlideshowSelection('{"ids":["1","2","1"]}')).toEqual([
			"1",
			"2",
		]);
		expect(parseSlideshowSelection(null)).toBeNull();
		expect(parseSlideshowSelection("{")).toBeNull();
		expect(parseSlideshowSelection('{"ids":[]}')).toBeNull();
		expect(parseSlideshowSelection('{"ids":[""]}')).toBeNull();
	});

	test("専用画面は引き継いだIDのうち管理情報にある画像だけを表示する", () => {
		const previousStorage = Object.getOwnPropertyDescriptor(
			globalThis,
			"sessionStorage",
		);
		Object.defineProperty(globalThis, "sessionStorage", {
			configurable: true,
			value: { getItem: () => '{"ids":["2","3","deleted"]}' },
		});
		try {
			const client = new QueryClient();
			client.setQueryData(["gallery-manage"], {
				items: [items[0], items[1], { ...items[2], category: "video" }],
				totals: { image: 0, video: 0, audio: 0, text: 0 },
				totalBytes: 0,
				settings: {},
			});
			const Page = SlideshowRoute.options.component;
			if (!Page) throw new Error("Slideshow page component is missing");
			const html = renderToStaticMarkup(
				<QueryClientProvider client={client}>
					<Page />
				</QueryClientProvider>,
			);
			expect(html).toContain("/api/gallery/2/file");
			expect(html).not.toContain("/api/gallery/1/file");
			expect(html).not.toContain("/api/gallery/3/file");
			expect(html).toContain("非公開");
		} finally {
			if (previousStorage)
				Object.defineProperty(globalThis, "sessionStorage", previousStorage);
			else Reflect.deleteProperty(globalThis, "sessionStorage");
		}
	});

	test("次の画像の読み込みを待ってフェードし、失敗時も元画像を残す", () => {
		const first = { key: "1", url: "/1", title: "画像1" };
		const second = { key: "2", url: "/2", title: "画像2" };
		const ready: SlideTransition = {
			shown: first,
			incoming: null,
			phase: "ready",
		};
		const loading = updateSlideTransition(ready, {
			type: "start",
			slide: second,
		});
		expect(loading).toEqual({
			shown: first,
			incoming: second,
			phase: "loading",
		});
		expect(updateSlideTransition(loading, { type: "loaded", key: "old" })).toBe(
			loading,
		);
		const fading = updateSlideTransition(loading, { type: "loaded", key: "2" });
		expect(fading).toEqual({ shown: first, incoming: second, phase: "fading" });
		expect(
			updateSlideTransition(fading, { type: "finished", key: "2" }),
		).toEqual({ shown: second, incoming: null, phase: "ready" });
		expect(
			updateSlideTransition(loading, { type: "failed", key: "2" }),
		).toEqual({ shown: first, incoming: null, phase: "error" });
		expect(
			updateSlideTransition(fading, { type: "start", slide: first }),
		).toEqual(ready);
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

import { describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import type { GalleryItem } from "@/lib/gallery";

mock.module("@better-t-app/env/web", () => ({
	env: { VITE_SERVER_URL: "https://api.example" },
}));
const { PublicGalleryItem, Route } = await import("../routes/gallery");

const item: GalleryItem = {
	id: "example",
	title: "作品",
	category: "image",
	mimeType: "image/png",
	sizeBytes: 12345,
	thumbnailSizeBytes: 123,
	isPublished: true,
	createdAt: "2025-01-01T00:00:00Z",
};

describe("公開ギャラリーの初期通信", () => {
	test("初期表示では低通信モードが有効で、画像を読み込まない", () => {
		const client = new QueryClient();
		client.setQueryData(["gallery-public", "all", 1], {
			items: [item],
			total: 1,
		});
		const GalleryPage = Route.options.component;
		if (!GalleryPage) throw new Error("Gallery page component is missing");
		const html = renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<GalleryPage />
			</QueryClientProvider>,
		);
		expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
		expect(html).not.toContain("/api/gallery/example/thumbnail");
		expect(html).not.toContain("/api/gallery/example/file");
	});

	test("通常モードは画像のサムネイルのみを読み込む", () => {
		const html = renderToStaticMarkup(
			<PublicGalleryItem item={item} lowData={false} />,
		);
		expect(html).toContain("/api/gallery/example/thumbnail");
		expect(html).not.toContain("/api/gallery/example/file");
	});

	test("低通信モードでは画像のサムネイルと原本を読み込まない", () => {
		const html = renderToStaticMarkup(
			<PublicGalleryItem item={item} lowData />,
		);
		expect(html).not.toContain("/api/gallery/example/thumbnail");
		expect(html).not.toContain("/api/gallery/example/file");
		expect(html).toContain("元画像を表示");
	});

	test("動画・音声・テキストは読み込み操作前に本体を参照しない", () => {
		for (const category of ["video", "audio", "text"] as const) {
			const html = renderToStaticMarkup(
				<PublicGalleryItem item={{ ...item, category }} lowData={false} />,
			);
			expect(html).not.toContain("/api/gallery/example/file");
			expect(html).not.toContain("/api/gallery/example/thumbnail");
		}
	});
});

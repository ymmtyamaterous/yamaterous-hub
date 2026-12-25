import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { GallerySlideshow } from "@/components/gallery-slideshow";
import { type GalleryManagement, galleryRequest } from "@/lib/gallery";
import {
	parseSlideshowSelection,
	slideshowSelectionKey,
} from "@/lib/gallery-slideshow";

export const Route = createFileRoute("/admin/slideshow")({
	component: AdminSlideshowPage,
});

function AdminSlideshowPage() {
	const [selection] = useState(() => {
		try {
			return parseSlideshowSelection(
				sessionStorage.getItem(slideshowSelectionKey),
			);
		} catch (error) {
			console.error("Failed to read slideshow selection:", error);
			return null;
		}
	});
	const [interval, setInterval] = useState("5");
	const [original, setOriginal] = useState(true);
	const query = useQuery({
		queryKey: ["gallery-manage"],
		queryFn: () => galleryRequest<GalleryManagement>("/manage"),
		enabled: selection !== null,
	});
	const images = useMemo(() => {
		const ids = new Set(selection);
		return (query.data?.items ?? []).filter(
			(item) => item.category === "image" && ids.has(item.id),
		);
	}, [query.data, selection]);

	return (
		<div className="fixed inset-0 z-[1000] overflow-y-auto bg-neutral-100 p-4 text-neutral-900 sm:p-6 dark:bg-neutral-950 dark:text-neutral-100">
			<div className="mx-auto max-w-7xl">
				{!selection ? (
					<p role="alert">
						再生対象を取得できませんでした。ギャラリー管理から開き直してください。
					</p>
				) : query.isLoading ? (
					<p>読み込み中...</p>
				) : query.isError ? (
					<p role="alert">ギャラリー管理情報を取得できませんでした。</p>
				) : images.length === 0 ? (
					<p role="alert">
						再生できる画像がありません。ギャラリー管理から開き直してください。
					</p>
				) : (
					<GallerySlideshow
						key={JSON.stringify(images.map((image) => image.id).sort())}
						items={images}
						interval={interval}
						onIntervalChange={setInterval}
						original={original}
						onOriginalChange={setOriginal}
						onClose={() => {
							window.close();
							if (!window.closed) window.location.assign("/admin/gallery");
						}}
					/>
				)}
				{(!selection || query.isError || (query.data && !images.length)) && (
					<Link to="/admin/gallery" className="mt-4 inline-block underline">
						ギャラリー管理へ戻る
					</Link>
				)}
			</div>
		</div>
	);
}

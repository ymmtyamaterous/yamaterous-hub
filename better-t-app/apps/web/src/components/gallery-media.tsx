import { useQuery } from "@tanstack/react-query";
import { type GalleryItem, galleryFileUrl } from "@/lib/gallery";

export function GalleryMedia({ item }: { item: GalleryItem }) {
	const url = galleryFileUrl(item.id);
	const text = useQuery({
		queryKey: ["gallery-text", item.id, item.isPublished],
		enabled: item.category === "text",
		queryFn: async () => {
			const response = await fetch(url, {
				credentials: "include",
				cache: "no-store",
			});
			if (!response.ok) throw new Error("テキストを取得できませんでした");
			return response.text();
		},
	});

	if (item.category === "image") {
		return (
			<img
				src={url}
				alt={item.title}
				crossOrigin="use-credentials"
				className="max-h-96 w-full object-contain"
			/>
		);
	}
	if (item.category === "video") {
		return (
			// biome-ignore lint/a11y/useMediaCaption: アップロードされた作品に字幕データは含まれない
			<video
				src={url}
				controls
				preload="metadata"
				crossOrigin="use-credentials"
				className="max-h-96 w-full"
			/>
		);
	}
	if (item.category === "audio") {
		return (
			// biome-ignore lint/a11y/useMediaCaption: アップロードされた作品に字幕データは含まれない
			<audio
				src={url}
				controls
				preload="metadata"
				crossOrigin="use-credentials"
				className="w-full"
			/>
		);
	}
	if (text.isPending) return <p>テキストを読み込み中...</p>;
	if (text.isError) return <p role="alert">テキストを取得できませんでした。</p>;
	return (
		<pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words">
			{text.data}
		</pre>
	);
}

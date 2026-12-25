import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { GalleryMedia } from "@/components/gallery-media";
import {
	type GalleryCategory,
	type GalleryItem,
	galleryCategories,
	galleryLabels,
	galleryRequest,
} from "@/lib/gallery";

export const Route = createFileRoute("/gallery")({ component: GalleryPage });

function GalleryPage() {
	const [category, setCategory] = useState<GalleryCategory | "all">("all");
	const query = useQuery({
		queryKey: ["gallery-public"],
		queryFn: () => galleryRequest<GalleryItem[]>("/list"),
	});
	const items = query.data?.filter(
		(item) => category === "all" || item.category === category,
	);

	return (
		<div className="mx-auto max-w-6xl px-4 py-12">
			<p className="font-mono text-[var(--sc-cyber)] text-sm tracking-widest">
				{"// AI GALLERY"}
			</p>
			<h1 className="mt-2 font-black text-4xl text-[var(--sc-text)]">
				ギャラリー
			</h1>
			<p className="mt-2 text-[var(--sc-muted)]">生成AIで制作した作品</p>
			<div className="my-8 flex flex-wrap gap-2">
				{(["all", ...galleryCategories] as const).map((value) => (
					<button
						key={value}
						type="button"
						onClick={() => setCategory(value)}
						aria-pressed={category === value}
						className={`rounded border px-4 py-2 text-sm ${category === value ? "border-[var(--sc-sakura)] bg-[var(--sc-sakura)] text-white" : "border-pink-200 text-[var(--sc-text)]"}`}
					>
						{value === "all" ? "すべて" : galleryLabels[value]}
					</button>
				))}
			</div>
			{query.isLoading && <p>読み込み中...</p>}
			{query.isError && <p role="alert">ギャラリーを取得できませんでした。</p>}
			{items?.length === 0 && <p>公開中の作品はありません。</p>}
			<div className="grid gap-6 md:grid-cols-2">
				{items?.map((item) => (
					<article
						key={item.id}
						className="min-w-0 rounded border border-pink-200 bg-white/80 p-4 dark:bg-neutral-900/80"
					>
						<h2 className="mb-1 break-words font-bold text-lg">{item.title}</h2>
						<p className="mb-4 text-[var(--sc-muted)] text-sm">
							{galleryLabels[item.category]}
						</p>
						<GalleryMedia item={item} />
					</article>
				))}
			</div>
		</div>
	);
}

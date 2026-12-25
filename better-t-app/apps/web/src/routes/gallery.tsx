import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { GalleryMedia } from "@/components/gallery-media";
import {
	formatBytes,
	type GalleryCategory,
	type GalleryItem,
	galleryCategories,
	galleryLabels,
	galleryRequest,
	galleryThumbnailUrl,
} from "@/lib/gallery";

export const Route = createFileRoute("/gallery")({ component: GalleryPage });

export function PublicGalleryItem({
	item,
	lowData,
}: {
	item: GalleryItem;
	lowData: boolean;
}) {
	const [loaded, setLoaded] = useState(false);
	const [thumbnailError, setThumbnailError] = useState(false);

	return (
		<article className="min-w-0 rounded border border-pink-200 bg-white/80 p-4 dark:bg-neutral-900/80">
			<h2 className="mb-1 break-words font-bold text-lg">{item.title}</h2>
			<p className="mb-4 text-[var(--sc-muted)] text-sm">
				{galleryLabels[item.category]} ・ {formatBytes(item.sizeBytes)}
			</p>
			{loaded ? (
				<GalleryMedia item={item} />
			) : (
				<div className="space-y-3">
					{item.category === "image" && !lowData && !thumbnailError && (
						<img
							src={galleryThumbnailUrl(item.id)}
							alt={`${item.title}のサムネイル`}
							loading="lazy"
							decoding="async"
							crossOrigin="use-credentials"
							onError={() => setThumbnailError(true)}
							className="max-h-80 w-full object-contain"
						/>
					)}
					{thumbnailError && (
						<p role="alert" className="text-sm">
							サムネイルを表示できませんでした。
						</p>
					)}
					<button
						type="button"
						onClick={() => setLoaded(true)}
						className="rounded border border-[var(--sc-sakura)] px-3 py-2 text-[var(--sc-sakura)] text-sm"
					>
						{item.category === "image"
							? "元画像を表示"
							: item.category === "text"
								? "テキストを表示"
								: "再生画面を読み込む"}
					</button>
					<p className="text-[var(--sc-muted)] text-xs">
						ファイル容量: {formatBytes(item.sizeBytes)}（通信量の目安）
					</p>
				</div>
			)}
		</article>
	);
}

function GalleryPage() {
	const [category, setCategory] = useState<GalleryCategory | "all">("all");
	const [page, setPage] = useState(1);
	const [lowData, setLowData] = useState(false);
	const query = useQuery({
		queryKey: ["gallery-public", category, page],
		queryFn: () => {
			const params = new URLSearchParams({ page: String(page) });
			if (category !== "all") params.set("category", category);
			return galleryRequest<{ items: GalleryItem[]; total: number }>(
				`/public?${params}`,
			);
		},
	});
	const items = query.data?.items;
	const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / 12));

	return (
		<div className="mx-auto max-w-6xl px-4 py-12">
			<p className="font-mono text-[var(--sc-cyber)] text-sm tracking-widest">
				{"// AI GALLERY"}
			</p>
			<h1 className="mt-2 font-black text-4xl text-[var(--sc-text)]">
				ギャラリー
			</h1>
			<p className="mt-2 text-[var(--sc-muted)]">生成AIで制作した作品</p>
			<label className="mt-6 flex items-start gap-2 text-sm">
				<input
					type="checkbox"
					checked={lowData}
					onChange={(event) => setLowData(event.target.checked)}
				/>
				<span>
					低通信モード{" "}
					<span className="text-[var(--sc-muted)]">
						（画像のサムネイルも自動で読み込みません）
					</span>
				</span>
			</label>
			<div className="my-8 flex flex-wrap gap-2">
				{(["all", ...galleryCategories] as const).map((value) => (
					<button
						key={value}
						type="button"
						onClick={() => {
							setCategory(value);
							setPage(1);
						}}
						aria-pressed={category === value}
						className={`rounded border px-4 py-2 text-sm ${category === value ? "border-[var(--sc-sakura)] bg-[var(--sc-sakura)] text-white" : "border-pink-200 text-[var(--sc-text)]"}`}
					>
						{value === "all" ? "すべて" : galleryLabels[value]}
					</button>
				))}
			</div>
			{query.isLoading && <p>読み込み中...</p>}
			{query.isError && <p role="alert">ギャラリーを取得できませんでした。</p>}
			{items?.length === 0 && (
				<p>
					{page > 1
						? "このページに作品はありません。"
						: "公開中の作品はありません。"}
				</p>
			)}
			<div className="grid gap-6 md:grid-cols-2">
				{items?.map((item) => (
					<PublicGalleryItem
						key={`${item.id}-${lowData}`}
						item={item}
						lowData={lowData}
					/>
				))}
			</div>
			{query.data && (pageCount > 1 || page > 1) && (
				<nav
					aria-label="ギャラリーのページ"
					className="mt-8 flex items-center justify-center gap-4"
				>
					<button
						type="button"
						disabled={page === 1}
						onClick={() => setPage((value) => value - 1)}
						className="rounded border px-3 py-2 disabled:opacity-40"
					>
						前へ
					</button>
					<span>
						{page} / {pageCount}
					</span>
					<button
						type="button"
						disabled={page >= pageCount}
						onClick={() => setPage((value) => value + 1)}
						className="rounded border px-3 py-2 disabled:opacity-40"
					>
						次へ
					</button>
				</nav>
			)}
		</div>
	);
}

import { useCallback, useEffect, useState } from "react";
import {
	formatBytes,
	type GalleryItem,
	galleryFileUrl,
	galleryThumbnailUrl,
} from "@/lib/gallery";
import { shuffleGalleryImages } from "@/lib/gallery-slideshow";

const buttonClass =
	"rounded-md border border-[var(--sc-sakura)] px-4 py-2 text-sm font-bold text-[var(--sc-sakura)] hover:bg-[var(--sc-surface)] disabled:cursor-not-allowed disabled:opacity-50";

function SlideImage({
	item,
	original,
}: {
	item: GalleryItem;
	original: boolean;
}) {
	const [error, setError] = useState(false);
	return error ? (
		<p role="alert">画像を読み込めませんでした。</p>
	) : (
		<img
			src={original ? galleryFileUrl(item.id) : galleryThumbnailUrl(item.id)}
			alt={item.title}
			crossOrigin="use-credentials"
			onError={() => setError(true)}
			className="max-h-[70vh] w-full object-contain"
		/>
	);
}

export function GallerySlideshow({
	items,
	interval,
	onIntervalChange,
	original,
	onOriginalChange,
	onClose,
}: {
	items: GalleryItem[];
	interval: string;
	onIntervalChange: (value: string) => void;
	original: boolean;
	onOriginalChange: (value: boolean) => void;
	onClose: () => void;
}) {
	const [order, setOrder] = useState(() => shuffleGalleryImages(items));
	const [index, setIndex] = useState(0);
	const [playing, setPlaying] = useState(true);
	const seconds = Number(interval);
	const validInterval =
		Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600;
	const item = items.find((image) => image.id === order[index]?.id);

	const next = useCallback(() => {
		if (index + 1 < order.length) {
			setIndex(index + 1);
		} else {
			const previous = order.slice(-items.length);
			setOrder([...previous, ...shuffleGalleryImages(items, item?.id)]);
			setIndex(previous.length);
		}
	}, [index, order, items, item?.id]);

	useEffect(() => {
		if (!playing || !validInterval || items.length < 2) return;
		const timer = setTimeout(next, seconds * 1000);
		return () => clearTimeout(timer);
	}, [playing, validInterval, seconds, items.length, next]);

	return (
		<section
			aria-label="画像スライドショー"
			className="space-y-4 rounded-xl border border-pink-200/80 bg-white/80 p-5 dark:border-neutral-700 dark:bg-neutral-900/80"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h3 className="font-bold text-lg">画像スライドショー</h3>
				<button type="button" className={buttonClass} onClick={onClose}>
					閉じる
				</button>
			</div>
			<div className="flex flex-wrap items-end gap-4">
				<label className="block text-sm">
					切り替え間隔（秒）
					<input
						type="number"
						min="1"
						max="3600"
						step="1"
						value={interval}
						onChange={(event) => onIntervalChange(event.target.value)}
						className="mt-1 block w-28 rounded-md border border-pink-200 bg-white px-3 py-2 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
					/>
				</label>
				<label className="block text-sm">
					画像の表示
					<select
						value={original ? "original" : "thumbnail"}
						onChange={(event) =>
							onOriginalChange(event.target.value === "original")
						}
						className="mt-1 block rounded-md border border-pink-200 bg-white px-3 py-2 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
					>
						<option value="original">元画像</option>
						<option value="thumbnail">サムネイル</option>
					</select>
				</label>
				<p className="text-[var(--sc-muted)] text-sm">
					元画像は通信量が多くなる場合があります。
				</p>
			</div>
			{!validInterval && (
				<p role="alert" className="text-red-700 text-sm dark:text-red-400">
					切り替え間隔は1〜3600秒の整数で入力してください。自動再生は停止中です。
				</p>
			)}
			{item && (
				<div className="space-y-2 text-center">
					<p className="break-words font-bold">{item.title}</p>
					<p className="text-[var(--sc-muted)] text-sm">
						{(index % items.length) + 1} / {items.length} ・{" "}
						{item.isPublished ? "公開中" : "非公開"} ・{" "}
						{original
							? formatBytes(item.sizeBytes)
							: item.thumbnailSizeBytes
								? formatBytes(item.thumbnailSizeBytes)
								: "サムネイル容量は生成後に反映"}
					</p>
					<SlideImage
						key={`${item.id}-${original}`}
						item={item}
						original={original}
					/>
				</div>
			)}
			<div className="flex flex-wrap justify-center gap-2">
				<button
					type="button"
					className={buttonClass}
					disabled={index === 0}
					onClick={() => setIndex(index - 1)}
				>
					前へ
				</button>
				<button
					type="button"
					className={buttonClass}
					disabled={items.length < 2}
					onClick={() => setPlaying(!playing)}
				>
					{playing ? "一時停止" : "再生"}
				</button>
				<button
					type="button"
					className={buttonClass}
					disabled={items.length < 2}
					onClick={next}
				>
					次へ
				</button>
			</div>
		</section>
	);
}

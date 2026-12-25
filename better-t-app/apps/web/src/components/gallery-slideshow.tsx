import { useCallback, useEffect, useRef, useState } from "react";
import {
	formatBytes,
	type GalleryItem,
	galleryFileUrl,
	galleryThumbnailUrl,
} from "@/lib/gallery";
import {
	type SlideTransition,
	shuffleGalleryImages,
	updateSlideTransition,
} from "@/lib/gallery-slideshow";

const buttonClass =
	"rounded-md border border-[var(--sc-sakura)] px-4 py-2 text-sm font-bold text-[var(--sc-sakura)] hover:bg-[var(--sc-surface)] disabled:cursor-not-allowed disabled:opacity-50";

function SlideImage({
	item,
	original,
	onPhaseChange,
}: {
	item: GalleryItem;
	original: boolean;
	onPhaseChange: (phase: SlideTransition["phase"]) => void;
}) {
	const url = original ? galleryFileUrl(item.id) : galleryThumbnailUrl(item.id);
	const key = `${item.id}-${original}`;
	const frame = useRef<number | null>(null);
	const [state, setState] = useState<SlideTransition>(() => ({
		shown: null,
		incoming: { key, url, title: item.title },
		phase: "loading",
	}));

	useEffect(() => {
		setState((previous) =>
			updateSlideTransition(previous, {
				type: "start",
				slide: { key, url, title: item.title },
			}),
		);
	}, [key, url, item.title]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: Cancel pending frames when the selected image changes.
	useEffect(() => {
		return () => {
			if (frame.current !== null) cancelAnimationFrame(frame.current);
			frame.current = null;
		};
	}, [key]);

	useEffect(() => {
		onPhaseChange(state.phase);
	}, [onPhaseChange, state.phase]);

	useEffect(() => {
		if (state.phase !== "fading" || !state.incoming) return;
		const incoming = state.incoming;
		const reducedMotion = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;
		const timer = window.setTimeout(
			() =>
				setState((previous) =>
					updateSlideTransition(previous, {
						type: "finished",
						key: incoming.key,
					}),
				),
			reducedMotion ? 0 : 1000,
		);
		return () => window.clearTimeout(timer);
	}, [state.phase, state.incoming]);

	const layers = [state.shown, state.incoming].filter(
		(slide) => slide !== null,
	);
	return (
		<div>
			<div className="relative h-[min(65vh,56rem)] min-h-64 overflow-hidden rounded-lg bg-neutral-950">
				{layers.map((slide) => {
					const incoming = slide.key === state.incoming?.key;
					return (
						<img
							key={slide.key}
							src={slide.url}
							alt={slide.title}
							aria-hidden={!incoming && state.incoming !== null}
							crossOrigin="use-credentials"
							onLoad={() => {
								if (!incoming) return;
								if (frame.current !== null) cancelAnimationFrame(frame.current);
								// Allow the initial transparent frame to paint, including for cached images.
								frame.current = requestAnimationFrame(() => {
									frame.current = requestAnimationFrame(() => {
										frame.current = null;
										setState((previous) =>
											updateSlideTransition(previous, {
												type: "loaded",
												key: slide.key,
											}),
										);
									});
								});
							}}
							onError={() => {
								if (!incoming) return;
								if (frame.current !== null) cancelAnimationFrame(frame.current);
								frame.current = null;
								setState((previous) =>
									updateSlideTransition(previous, {
										type: "failed",
										key: slide.key,
									}),
								);
							}}
							className={`absolute inset-0 h-full w-full bg-neutral-950 object-contain transition-opacity duration-1000 motion-reduce:transition-none ${incoming && state.phase !== "fading" ? "opacity-0" : "opacity-100"}`}
						/>
					);
				})}
			</div>
			{state.phase === "loading" && (
				<p role="status" className="mt-2 text-sm">
					画像を読み込み中...
				</p>
			)}
			{state.phase === "error" && (
				<p role="alert" className="mt-2 text-sm">
					画像を読み込めませんでした。
				</p>
			)}
		</div>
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
	const [phase, setPhase] = useState<SlideTransition["phase"]>("loading");
	const seconds = Number(interval);
	const validInterval =
		Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600;
	const item = items.find((image) => image.id === order[index]?.id);

	const next = useCallback(() => {
		setPhase("loading");
		if (index + 1 < order.length) {
			setIndex(index + 1);
		} else {
			const previous = order.slice(-items.length);
			setOrder([...previous, ...shuffleGalleryImages(items, item?.id)]);
			setIndex(previous.length);
		}
	}, [index, order, items, item?.id]);

	useEffect(() => {
		if (
			!playing ||
			!validInterval ||
			items.length < 2 ||
			(phase !== "ready" && phase !== "error")
		)
			return;
		const timer = setTimeout(next, seconds * 1000);
		return () => clearTimeout(timer);
	}, [playing, validInterval, seconds, items.length, next, phase]);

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
						onChange={(event) => {
							setPhase("loading");
							onOriginalChange(event.target.value === "original");
						}}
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
						item={item}
						original={original}
						onPhaseChange={setPhase}
					/>
				</div>
			)}
			<div className="flex flex-wrap justify-center gap-2">
				<button
					type="button"
					className={buttonClass}
					disabled={index === 0}
					onClick={() => {
						setPhase("loading");
						setIndex(index - 1);
					}}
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

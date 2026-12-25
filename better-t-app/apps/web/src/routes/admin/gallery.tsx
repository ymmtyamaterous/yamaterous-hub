import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { GalleryMedia } from "@/components/gallery-media";
import {
	formatBytes,
	type GalleryCategory,
	type GalleryManagement,
	type GallerySettings,
	galleryCategories,
	galleryLabels,
	galleryRequest,
} from "@/lib/gallery";

export const Route = createFileRoute("/admin/gallery")({
	component: AdminGalleryPage,
});

const mib = 1024 * 1024;
const accept: Record<GalleryCategory, string> = {
	image: "image/jpeg,image/png,image/gif,image/webp",
	video: "video/mp4,video/webm",
	audio:
		"audio/mpeg,audio/mp4,audio/x-m4a,audio/m4a,audio/ogg,audio/wav,audio/x-wav,audio/webm",
	text: ".txt,text/plain",
};
const inputClass =
	"w-full rounded border border-pink-200 bg-white p-2 text-neutral-900";
const buttonClass =
	"rounded border border-[var(--sc-sakura)] px-3 py-2 text-sm text-[var(--sc-sakura)] disabled:opacity-50";

function message(error: Error) {
	if (error.message === "File exceeds the upload limit")
		return "ファイルが設定された上限を超えています。";
	if (error.message === "Unsupported file type")
		return "対応していないファイル形式です。";
	if (error.message === "Text must be UTF-8")
		return "テキストはUTF-8形式で保存してください。";
	if (error.message === "Invalid title or category")
		return "タイトルと種類を確認してください。";
	return error.message;
}

function SettingsForm({
	settings,
	save,
	pending,
}: {
	settings: GallerySettings;
	save: (settings: GallerySettings) => void;
	pending: boolean;
}) {
	const [values, setValues] = useState<Record<GalleryCategory, string>>({
		image: String(settings.imageLimitBytes / mib),
		video: String(settings.videoLimitBytes / mib),
		audio: String(settings.audioLimitBytes / mib),
		text: String(settings.textLimitBytes / mib),
	});
	function submit(event: FormEvent) {
		event.preventDefault();
		const bytes = galleryCategories.map(
			(category) => Number(values[category]) * mib,
		);
		if (bytes.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
			toast.error(
				"上限は正の数値で、バイト単位の整数になるよう入力してください。",
			);
			return;
		}
		const [imageLimitBytes, videoLimitBytes, audioLimitBytes, textLimitBytes] =
			bytes;
		if (
			imageLimitBytes === undefined ||
			videoLimitBytes === undefined ||
			audioLimitBytes === undefined ||
			textLimitBytes === undefined
		)
			return;
		save({ imageLimitBytes, videoLimitBytes, audioLimitBytes, textLimitBytes });
	}
	return (
		<form onSubmit={submit} className="space-y-3">
			<h2 className="font-bold text-xl">アップロード上限</h2>
			<p className="text-[var(--sc-muted)] text-sm">
				1ファイルあたりの上限（MiB）。変更は新規登録に適用されます。
			</p>
			<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
				{galleryCategories.map((category) => (
					<label key={category} className="block text-sm">
						{galleryLabels[category]}
						<input
							className={inputClass}
							type="number"
							min="0.000001"
							step="any"
							required
							value={values[category]}
							onChange={(event) =>
								setValues({ ...values, [category]: event.target.value })
							}
						/>
					</label>
				))}
			</div>
			<button className={buttonClass} type="submit" disabled={pending}>
				上限を保存
			</button>
		</form>
	);
}

function AdminGalleryPage() {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryKey: ["gallery-manage"],
		queryFn: () => galleryRequest<GalleryManagement>("/manage"),
	});
	const [title, setTitle] = useState("");
	const [category, setCategory] = useState<GalleryCategory>("image");
	const [textMode, setTextMode] = useState(false);
	const [text, setText] = useState("");
	const [file, setFile] = useState<File | null>(null);
	const [fileKey, setFileKey] = useState(0);
	const refresh = async () => {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: ["gallery-manage"] }),
			queryClient.invalidateQueries({ queryKey: ["gallery-public"] }),
		]);
	};
	const upload = useMutation({
		mutationFn: async () => {
			const body =
				category === "text" && textMode
					? new Blob([text], { type: "text/plain" })
					: file;
			if (!body) throw new Error("ファイルを選択してください。");
			const type = category === "text" ? "text/plain" : body.type;
			if (!type) throw new Error("ファイル形式を判別できません。");
			const params = new URLSearchParams({ title: title.trim(), category });
			return galleryRequest<{ id: string; sizeBytes: number }>(
				`/upload?${params}`,
				{
					method: "POST",
					headers: { "Content-Type": type },
					body,
				},
			);
		},
		onSuccess: async () => {
			setTitle("");
			setText("");
			setFile(null);
			setFileKey((value) => value + 1);
			await refresh();
			toast.success("非公開作品として登録しました。");
		},
		onError: (error) => toast.error(message(error)),
	});
	const visibility = useMutation({
		mutationFn: ({ id, isPublished }: { id: string; isPublished: boolean }) =>
			galleryRequest(`/${id}/visibility`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ isPublished }),
			}),
		onSuccess: refresh,
		onError: (error) => toast.error(message(error)),
	});
	const remove = useMutation({
		mutationFn: (id: string) => galleryRequest(`/${id}`, { method: "DELETE" }),
		onSuccess: async () => {
			await refresh();
			toast.success("削除しました。");
		},
		onError: (error) => toast.error(message(error)),
	});
	const saveSettings = useMutation({
		mutationFn: (settings: GallerySettings) =>
			galleryRequest("/settings", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(settings),
			}),
		onSuccess: async () => {
			await refresh();
			toast.success("上限を保存しました。");
		},
		onError: (error) => toast.error(message(error)),
	});
	const selectedSize =
		category === "text" && textMode ? new Blob([text]).size : file?.size;

	if (query.isLoading) return <p>読み込み中...</p>;
	if (query.isError || !query.data)
		return <p role="alert">ギャラリー管理情報を取得できませんでした。</p>;
	const { items, totals, totalBytes, settings } = query.data;
	return (
		<div className="mx-auto max-w-6xl space-y-10">
			<div>
				<p className="font-mono text-[var(--sc-cyber)] text-sm">{"// ADMIN"}</p>
				<h1 className="font-bold text-3xl">ギャラリー管理</h1>
			</div>
			<section className="space-y-3">
				<h2 className="font-bold text-xl">保存容量</h2>
				<p>
					総容量: <strong>{formatBytes(totalBytes)}</strong>
				</p>
				<div className="flex flex-wrap gap-4">
					{galleryCategories.map((kind) => (
						<span key={kind}>
							{galleryLabels[kind]}: {formatBytes(totals[kind])}
						</span>
					))}
				</div>
			</section>
			<section>
				<SettingsForm
					settings={settings}
					save={(value) => saveSettings.mutate(value)}
					pending={saveSettings.isPending}
				/>
			</section>
			<form
				className="space-y-4"
				onSubmit={(event) => {
					event.preventDefault();
					upload.mutate();
				}}
			>
				<h2 className="font-bold text-xl">作品を登録</h2>
				<label className="block text-sm">
					タイトル
					<input
						required
						maxLength={200}
						className={inputClass}
						value={title}
						onChange={(event) => setTitle(event.target.value)}
					/>
				</label>
				<label className="block text-sm">
					種類
					<select
						className={inputClass}
						value={category}
						onChange={(event) => {
							setCategory(event.target.value as GalleryCategory);
							setFile(null);
							setFileKey((value) => value + 1);
						}}
					>
						{galleryCategories.map((kind) => (
							<option key={kind} value={kind}>
								{galleryLabels[kind]}
							</option>
						))}
					</select>
				</label>
				{category === "text" && (
					<label className="flex gap-2">
						<input
							type="checkbox"
							checked={textMode}
							onChange={(event) => setTextMode(event.target.checked)}
						/>
						テキストを直接入力
					</label>
				)}
				{category === "text" && textMode ? (
					<label className="block text-sm">
						本文
						<textarea
							required
							className={`${inputClass} min-h-40`}
							value={text}
							onChange={(event) => setText(event.target.value)}
						/>
					</label>
				) : (
					<label className="block text-sm">
						ファイル
						<input
							key={fileKey}
							required
							type="file"
							accept={accept[category]}
							className={inputClass}
							onChange={(event) => setFile(event.target.files?.[0] ?? null)}
						/>
					</label>
				)}
				{selectedSize !== undefined && (
					<p className="text-sm">選択した容量: {formatBytes(selectedSize)}</p>
				)}
				<button
					className={buttonClass}
					type="submit"
					disabled={upload.isPending}
				>
					{upload.isPending ? "アップロード中..." : "非公開で登録"}
				</button>
			</form>
			<section className="space-y-4">
				<h2 className="font-bold text-xl">登録済み作品</h2>
				{items.length === 0 && <p>作品はまだありません。</p>}
				<div className="grid gap-5 lg:grid-cols-2">
					{items.map((item) => (
						<article
							key={item.id}
							className="min-w-0 space-y-3 rounded border border-pink-200 bg-white/80 p-4 dark:bg-neutral-900/80"
						>
							<h3 className="break-words font-bold">{item.title}</h3>
							<p className="text-[var(--sc-muted)] text-sm">
								{galleryLabels[item.category]} / {formatBytes(item.sizeBytes)} /{" "}
								{item.isPublished ? "公開中" : "非公開"}
							</p>
							<GalleryMedia item={item} />
							<div className="flex gap-2">
								<button
									className={buttonClass}
									type="button"
									disabled={visibility.isPending}
									onClick={() =>
										visibility.mutate({
											id: item.id,
											isPublished: !item.isPublished,
										})
									}
								>
									{item.isPublished ? "非公開にする" : "公開する"}
								</button>
								<button
									className={buttonClass}
									type="button"
									disabled={remove.isPending}
									onClick={() => {
										if (window.confirm(`「${item.title}」を削除しますか？`))
											remove.mutate(item.id);
									}}
								>
									削除
								</button>
							</div>
						</article>
					))}
				</div>
			</section>
		</div>
	);
}

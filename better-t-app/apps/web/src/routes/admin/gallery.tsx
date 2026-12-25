import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
	BarChart3,
	FilePlus2,
	FileText,
	FolderOpen,
	Image,
	LayoutGrid,
	List,
	LockKeyhole,
	Music,
	Settings2,
	UploadCloud,
	Video,
	X,
} from "lucide-react";
import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { GalleryMedia } from "@/components/gallery-media";
import { GallerySlideshow } from "@/components/gallery-slideshow";
import {
	formatBytes,
	type GalleryCategory,
	type GalleryItem,
	type GalleryManagement,
	type GallerySettings,
	galleryCategories,
	galleryLabels,
	galleryRequest,
} from "@/lib/gallery";
import { galleryFileError, galleryFileTypes } from "@/lib/gallery-file";
import {
	filterGalleryItems,
	type GallerySort,
	type GalleryVisibility,
} from "@/lib/gallery-list";

export const Route = createFileRoute("/admin/gallery")({
	component: AdminGalleryPage,
});

const mib = 1024 * 1024;
type Section = "items" | "upload" | "storage" | "settings";
const sections = [
	{ id: "items", label: "作品一覧", icon: FolderOpen },
	{ id: "upload", label: "作品を登録", icon: FilePlus2 },
	{ id: "storage", label: "容量概要", icon: BarChart3 },
	{ id: "settings", label: "上限設定", icon: Settings2 },
] as const;
const categoryIcons = {
	image: Image,
	video: Video,
	audio: Music,
	text: FileText,
};
const inputClass =
	"mt-2 w-full rounded-md border border-pink-200 bg-white px-3 py-2.5 text-neutral-900 outline-none focus:border-[var(--sc-sakura)] focus:ring-2 focus:ring-pink-200 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100";
const buttonClass =
	"rounded-md border border-[var(--sc-sakura)] px-4 py-2 text-sm font-bold text-[var(--sc-sakura)] transition hover:bg-[var(--sc-surface)] disabled:cursor-not-allowed disabled:opacity-50";
const panelClass =
	"rounded-xl border border-pink-200/80 bg-white/80 p-5 shadow-sm dark:border-neutral-700 dark:bg-neutral-900/80 sm:p-7";

function message(error: Error) {
	if (error.message === "File exceeds the upload limit")
		return "ファイルが設定された上限を超えています。";
	if (error.message === "Unsupported file type")
		return "対応していないファイル形式です。";
	if (error.message === "Text must be UTF-8")
		return "テキストはUTF-8形式で保存してください。";
	if (error.message === "Image thumbnail could not be generated")
		return "画像を処理できませんでした。画像形式と画素数（最大4000万画素）を確認してください。";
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
		<form onSubmit={submit} className={`${panelClass} space-y-5`}>
			<div>
				<h2 className="font-bold text-xl">アップロード上限</h2>
				<p className="text-[var(--sc-muted)] text-sm">
					1ファイルあたりの上限（MiB）。変更は新規登録に適用されます。
				</p>
			</div>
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

function FileDropzone({
	category,
	file,
	limit,
	disabled,
	onChange,
}: {
	category: GalleryCategory;
	file: File | null;
	limit: number;
	disabled: boolean;
	onChange: (file: File | null) => void;
}) {
	const inputRef = useRef<HTMLInputElement>(null);
	const dragDepth = useRef(0);
	const [dragging, setDragging] = useState(false);
	const [error, setError] = useState<string | null>(null);

	function selectFiles(files: File[]) {
		const validationError = galleryFileError(files, category, limit);
		setError(validationError);
		onChange(validationError ? null : (files[0] ?? null));
	}

	function handleDrop(event: DragEvent<HTMLFieldSetElement>) {
		event.preventDefault();
		dragDepth.current = 0;
		setDragging(false);
		if (!disabled) selectFiles(Array.from(event.dataTransfer.files));
	}

	return (
		<div className="space-y-2">
			<p className="font-bold text-sm">ファイル</p>
			<fieldset
				onDragEnter={(event) => {
					event.preventDefault();
					if (!disabled && event.dataTransfer.types.includes("Files")) {
						dragDepth.current++;
						setDragging(true);
					}
				}}
				onDragOver={(event) => {
					event.preventDefault();
					event.dataTransfer.dropEffect = disabled ? "none" : "copy";
				}}
				onDragLeave={(event) => {
					event.preventDefault();
					dragDepth.current = Math.max(0, dragDepth.current - 1);
					if (dragDepth.current === 0) setDragging(false);
				}}
				onDrop={handleDrop}
				className={`rounded-xl border-2 border-dashed px-5 py-9 text-center transition ${dragging ? "border-[var(--sc-sakura)] bg-pink-100/70 dark:bg-pink-950/40" : "border-pink-200 bg-pink-50/40 dark:border-neutral-700 dark:bg-neutral-800/50"}`}
			>
				<legend className="sr-only">ファイルのアップロード</legend>
				<UploadCloud
					aria-hidden="true"
					size={32}
					className="mx-auto mb-3 text-[var(--sc-sakura)]"
				/>
				<p className="font-bold">
					{dragging ? "ここにドロップ" : "ファイルをここにドラッグ＆ドロップ"}
				</p>
				<p className="mt-1 text-[var(--sc-muted)] text-sm">または</p>
				<input
					ref={inputRef}
					type="file"
					accept={galleryFileTypes[category].accept}
					className="sr-only"
					tabIndex={-1}
					disabled={disabled}
					onChange={(event) => {
						if (event.target.files?.length)
							selectFiles(Array.from(event.target.files));
						event.target.value = "";
					}}
				/>
				<button
					type="button"
					className={`${buttonClass} mt-3 bg-white dark:bg-neutral-900`}
					disabled={disabled}
					onClick={() => inputRef.current?.click()}
				>
					ファイルを選択
				</button>
				<p className="mt-4 text-[var(--sc-muted)] text-xs">
					{galleryFileTypes[category].label} ・ 上限 {formatBytes(limit)} ・
					1ファイル
				</p>
			</fieldset>
			{error && (
				<p role="alert" className="text-red-700 text-sm dark:text-red-400">
					{error}
				</p>
			)}
			{file && (
				<div className="flex items-center gap-3 rounded-lg border border-pink-200 bg-white px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900">
					<FileText
						size={20}
						aria-hidden="true"
						className="shrink-0 text-[var(--sc-cyber)]"
					/>
					<div className="min-w-0 flex-1">
						<p className="break-all font-bold text-sm">{file.name}</p>
						<p className="text-[var(--sc-muted)] text-xs">
							{formatBytes(file.size)}
						</p>
					</div>
					<button
						type="button"
						aria-label="選択したファイルを解除"
						className="rounded p-2 text-[var(--sc-muted)] hover:bg-pink-50 dark:hover:bg-neutral-800"
						disabled={disabled}
						onClick={() => {
							onChange(null);
							setError(null);
						}}
					>
						<X size={18} />
					</button>
				</div>
			)}
		</div>
	);
}

function ListPreview({ item }: { item: GalleryItem }) {
	const [open, setOpen] = useState(false);
	return (
		<details
			className="text-sm"
			onToggle={(event) => setOpen(event.currentTarget.open)}
		>
			<summary className="cursor-pointer text-[var(--sc-cyber)]">
				プレビューを表示
			</summary>
			{open && (
				<div className="mt-4">
					<GalleryMedia item={item} />
				</div>
			)}
		</details>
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
	const [section, setSection] = useState<Section>("items");
	const [view, setView] = useState<"tile" | "list">("list");
	const [search, setSearch] = useState("");
	const [filterCategory, setFilterCategory] = useState<GalleryCategory | "all">(
		"all",
	);
	const [filterVisibility, setFilterVisibility] =
		useState<GalleryVisibility>("all");
	const [sort, setSort] = useState<GallerySort>("newest");
	const [slideshowOpen, setSlideshowOpen] = useState(false);
	const [slideshowInterval, setSlideshowInterval] = useState("5");
	const [slideshowOriginal, setSlideshowOriginal] = useState(true);
	const refresh = async () => {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: ["gallery-manage"] }),
			queryClient.invalidateQueries({ queryKey: ["gallery-public"] }),
		]);
	};
	const upload = useMutation({
		mutationFn: async () => {
			if (!title.trim()) throw new Error("タイトルを入力してください。");
			const body =
				category === "text" && textMode
					? new Blob([text], { type: "text/plain" })
					: file;
			if (!body) throw new Error("ファイルを選択してください。");
			const limit = query.data?.settings[`${category}LimitBytes`];
			if (limit === undefined)
				throw new Error("アップロード上限を取得できませんでした。");
			if (file && !(category === "text" && textMode)) {
				const error = galleryFileError([file], category, limit);
				if (error) throw new Error(error);
			} else if (body.size > limit) {
				throw new Error("File exceeds the upload limit");
			}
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
			await refresh();
			toast.success("非公開作品として登録しました。");
			setSection("items");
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
	const limit = settings[`${category}LimitBytes`];
	const filteredItems = filterGalleryItems(items, {
		search,
		category: filterCategory,
		visibility: filterVisibility,
		sort,
	});
	const slideshowImages = filteredItems.filter(
		(item) => item.category === "image",
	);
	return (
		<div className="mx-auto max-w-6xl space-y-7">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<p className="font-mono text-[var(--sc-cyber)] text-sm">
						{"// ADMIN"}
					</p>
					<h1 className="font-bold text-3xl">ギャラリー管理</h1>
					<p className="mt-2 text-[var(--sc-muted)] text-sm">
						作品の公開や保存容量を管理します。
					</p>
				</div>
				<button
					type="button"
					className={`${buttonClass} flex items-center gap-2`}
					onClick={() => setSection("upload")}
				>
					<FilePlus2 size={16} aria-hidden="true" />
					作品を登録
				</button>
			</div>
			<nav
				aria-label="ギャラリー管理メニュー"
				className="flex gap-1 overflow-x-auto rounded-lg border border-pink-200/70 bg-white/70 p-1 dark:border-neutral-700 dark:bg-neutral-900/70"
			>
				{sections.map(({ id, label, icon: Icon }) => (
					<button
						key={id}
						type="button"
						aria-current={section === id ? "page" : undefined}
						onClick={() => {
							setSection(id);
							if (id !== "items") setSlideshowOpen(false);
						}}
						className={`flex shrink-0 items-center gap-2 rounded-md px-4 py-2.5 font-bold text-sm transition ${section === id ? "bg-[var(--sc-sakura)] text-white" : "text-[var(--sc-muted)] hover:bg-[var(--sc-surface)]"}`}
					>
						<Icon size={16} aria-hidden="true" />
						{label}
					</button>
				))}
			</nav>
			<div hidden={section !== "items"}>
				<section className="space-y-5">
					<div className="flex flex-wrap items-end justify-between gap-2">
						<div>
							<h2 className="font-bold text-xl">登録済み作品</h2>
							<p className="mt-1 text-[var(--sc-muted)] text-sm">
								公開状態の変更や作品の削除ができます。
							</p>
						</div>
						<p className="text-[var(--sc-muted)] text-sm">
							{items.length} 件 ・ 公開中{" "}
							{items.filter((item) => item.isPublished).length} 件
						</p>
					</div>
					{items.length > 0 && (
						<div className={`${panelClass} space-y-4`}>
							<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_10rem_10rem_12rem]">
								<label className="block font-bold text-sm">
									タイトル検索
									<input
										type="search"
										className={inputClass}
										value={search}
										onChange={(event) => setSearch(event.target.value)}
										placeholder="タイトルを入力"
									/>
								</label>
								<label className="block font-bold text-sm">
									種類
									<select
										className={inputClass}
										value={filterCategory}
										onChange={(event) =>
											setFilterCategory(
												event.target.value as GalleryCategory | "all",
											)
										}
									>
										<option value="all">すべての種類</option>
										{galleryCategories.map((kind) => (
											<option key={kind} value={kind}>
												{galleryLabels[kind]}
											</option>
										))}
									</select>
								</label>
								<label className="block font-bold text-sm">
									公開状態
									<select
										className={inputClass}
										value={filterVisibility}
										onChange={(event) =>
											setFilterVisibility(
												event.target.value as GalleryVisibility,
											)
										}
									>
										<option value="all">すべての公開状態</option>
										<option value="published">公開中</option>
										<option value="private">非公開</option>
									</select>
								</label>
								<label className="block font-bold text-sm">
									並び替え
									<select
										className={inputClass}
										value={sort}
										onChange={(event) =>
											setSort(event.target.value as GallerySort)
										}
									>
										<option value="newest">登録日時が新しい順</option>
										<option value="oldest">登録日時が古い順</option>
										<option value="title-asc">タイトル順（昇順）</option>
										<option value="title-desc">タイトル順（降順）</option>
										<option value="size-desc">容量が大きい順</option>
										<option value="size-asc">容量が小さい順</option>
									</select>
								</label>
							</div>
							<div className="flex flex-wrap items-center justify-between gap-3">
								<p
									className="text-[var(--sc-muted)] text-sm"
									aria-live="polite"
								>
									{filteredItems.length} 件表示 / 全 {items.length} 件
								</p>
								<button
									type="button"
									className={buttonClass}
									disabled={!slideshowOpen && slideshowImages.length === 0}
									onClick={() => setSlideshowOpen(!slideshowOpen)}
								>
									{slideshowOpen
										? "スライドショーを閉じる"
										: "画像スライドショー"}
									（{slideshowImages.length}件）
								</button>
								<fieldset className="flex gap-2">
									<legend className="sr-only">表示方法</legend>
									<button
										type="button"
										aria-pressed={view === "tile"}
										onClick={() => setView("tile")}
										className={`${buttonClass} flex items-center gap-1.5 ${view === "tile" ? "bg-[var(--sc-surface)]" : ""}`}
									>
										<LayoutGrid size={16} aria-hidden="true" />
										タイル
									</button>
									<button
										type="button"
										aria-pressed={view === "list"}
										onClick={() => setView("list")}
										className={`${buttonClass} flex items-center gap-1.5 ${view === "list" ? "bg-[var(--sc-surface)]" : ""}`}
									>
										<List size={16} aria-hidden="true" />
										リスト
									</button>
								</fieldset>
							</div>
						</div>
					)}
					{section === "items" &&
						slideshowOpen &&
						(slideshowImages.length ? (
							<GallerySlideshow
								key={JSON.stringify(
									slideshowImages.map((item) => item.id).sort(),
								)}
								items={slideshowImages}
								interval={slideshowInterval}
								onIntervalChange={setSlideshowInterval}
								original={slideshowOriginal}
								onOriginalChange={setSlideshowOriginal}
								onClose={() => setSlideshowOpen(false)}
							/>
						) : (
							<p role="status">条件に一致する画像はありません。</p>
						))}
					{items.length === 0 && (
						<div className={`${panelClass} py-12 text-center`}>
							<FolderOpen
								aria-hidden="true"
								className="mx-auto mb-3 text-[var(--sc-sakura)]"
							/>
							<p>作品はまだありません。</p>
							<button
								type="button"
								className={`${buttonClass} mt-4`}
								onClick={() => setSection("upload")}
							>
								最初の作品を登録
							</button>
						</div>
					)}
					{items.length > 0 && filteredItems.length === 0 && (
						<div className={`${panelClass} text-center`}>
							<p>条件に一致する作品はありません。</p>
							<button
								type="button"
								className={`${buttonClass} mt-4`}
								onClick={() => {
									setSearch("");
									setFilterCategory("all");
									setFilterVisibility("all");
								}}
							>
								検索条件をクリア
							</button>
						</div>
					)}
					<div
						className={
							view === "tile" ? "grid gap-5 lg:grid-cols-2" : "space-y-3"
						}
					>
						{filteredItems.map((item) => (
							<article
								key={item.id}
								className={`${panelClass} min-w-0 space-y-4`}
							>
								<div
									className={
										view === "list"
											? "flex flex-wrap items-center justify-between gap-3"
											: "space-y-3"
									}
								>
									<div className="min-w-0">
										<h3 className="break-words font-bold">{item.title}</h3>
										<p className="mt-1 text-[var(--sc-muted)] text-sm">
											{galleryLabels[item.category]} /{" "}
											{formatBytes(item.sizeBytes)} /{" "}
											{item.isPublished ? "公開中" : "非公開"} /{" "}
											{new Date(item.createdAt).toLocaleDateString("ja-JP")}
										</p>
									</div>
									<div className="flex flex-wrap gap-2">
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
								</div>
								{view === "tile" ? (
									<GalleryMedia item={item} />
								) : (
									<ListPreview item={item} />
								)}
							</article>
						))}
					</div>
				</section>
			</div>
			<div hidden={section !== "upload"}>
				<form
					className={`${panelClass} mx-auto max-w-3xl space-y-5`}
					onSubmit={(event) => {
						event.preventDefault();
						upload.mutate();
					}}
				>
					<div>
						<h2 className="font-bold text-xl">作品を登録</h2>
						<p className="mt-1 text-[var(--sc-muted)] text-sm">
							画像・動画・音声・テキストを追加できます。
						</p>
					</div>
					<fieldset
						disabled={upload.isPending}
						className="space-y-5 disabled:opacity-70"
					>
						<label className="block font-bold text-sm">
							タイトル
							<input
								required
								maxLength={200}
								className={inputClass}
								value={title}
								onChange={(event) => setTitle(event.target.value)}
							/>
						</label>
						<label className="block font-bold text-sm">
							種類
							<select
								className={inputClass}
								value={category}
								onChange={(event) => {
									setCategory(event.target.value as GalleryCategory);
									setFile(null);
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
							<label className="flex items-center gap-2 text-sm">
								<input
									type="checkbox"
									checked={textMode}
									onChange={(event) => setTextMode(event.target.checked)}
								/>
								テキストを直接入力
							</label>
						)}
						{category === "text" && textMode ? (
							<label className="block font-bold text-sm">
								本文
								<textarea
									required
									className={`${inputClass} min-h-40`}
									value={text}
									onChange={(event) => setText(event.target.value)}
								/>
								<span className="mt-1 block font-normal text-[var(--sc-muted)]">
									{formatBytes(selectedSize ?? 0)} / {formatBytes(limit)}
								</span>
							</label>
						) : (
							<FileDropzone
								key={category}
								category={category}
								file={file}
								limit={limit}
								disabled={upload.isPending}
								onChange={setFile}
							/>
						)}
					</fieldset>
					<div className="flex flex-wrap items-center justify-between gap-3 border-pink-100 border-t pt-4 dark:border-neutral-700">
						<p className="flex items-center gap-2 text-[var(--sc-muted)] text-sm">
							<LockKeyhole size={16} aria-hidden="true" />
							登録後は非公開です。
						</p>
						<button
							className={`${buttonClass} hover:!bg-[var(--sc-sakura)] bg-[var(--sc-sakura)] text-white hover:opacity-90`}
							type="submit"
							disabled={upload.isPending}
						>
							{upload.isPending ? "アップロード中..." : "非公開で登録"}
						</button>
					</div>
				</form>
			</div>
			<div hidden={section !== "storage"}>
				<section className="space-y-5">
					<div>
						<h2 className="font-bold text-xl">容量概要</h2>
						<p className="mt-1 text-[var(--sc-muted)] text-sm">
							公開・非公開を含む作品の保存容量です。
						</p>
					</div>
					<div
						className={`${panelClass} flex flex-wrap items-center justify-between gap-3`}
					>
						<div>
							<p className="text-[var(--sc-muted)] text-sm">総保存容量</p>
							<p className="mt-1 font-bold text-3xl">
								{formatBytes(totalBytes)}
							</p>
						</div>
						<p className="text-[var(--sc-muted)] text-sm">
							登録作品 {items.length} 件
						</p>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						{galleryCategories.map((kind) => {
							const Icon = categoryIcons[kind];
							const percentage = totalBytes
								? (totals[kind] / totalBytes) * 100
								: 0;
							return (
								<div key={kind} className={panelClass}>
									<div className="flex items-center justify-between">
										<span className="flex items-center gap-2 font-bold">
											<Icon
												size={18}
												aria-hidden="true"
												className="text-[var(--sc-cyber)]"
											/>
											{galleryLabels[kind]}
										</span>
										<span className="text-[var(--sc-muted)] text-xs">
											{items.filter((item) => item.category === kind).length} 件
										</span>
									</div>
									<p className="mt-4 font-bold text-2xl">
										{formatBytes(totals[kind])}
									</p>
									<div className="mt-4 h-1.5 overflow-hidden rounded-full bg-pink-100 dark:bg-neutral-700">
										<div
											className="h-full rounded-full bg-[var(--sc-sakura)]"
											style={{ width: `${percentage}%` }}
										/>
									</div>
									<p className="mt-2 text-[var(--sc-muted)] text-xs">
										総容量の {percentage.toFixed(1)}%
									</p>
								</div>
							);
						})}
					</div>
				</section>
			</div>
			<div hidden={section !== "settings"}>
				<SettingsForm
					settings={settings}
					save={(value) => saveSettings.mutate(value)}
					pending={saveSettings.isPending}
				/>
			</div>
		</div>
	);
}

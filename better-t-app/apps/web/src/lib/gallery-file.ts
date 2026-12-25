import type { GalleryCategory } from "./gallery";

export const galleryFileTypes: Record<
	GalleryCategory,
	{ accept: string; label: string }
> = {
	image: {
		accept: "image/jpeg,image/png,image/gif,image/webp",
		label: "JPEG / PNG / GIF / WebP",
	},
	video: { accept: "video/mp4,video/webm", label: "MP4 / WebM" },
	audio: {
		accept:
			"audio/mpeg,audio/mp4,audio/x-m4a,audio/m4a,audio/ogg,audio/wav,audio/x-wav,audio/webm",
		label: "MP3 / M4A / Ogg / WAV / WebM",
	},
	text: { accept: ".txt,text/plain", label: "UTF-8 テキスト（.txt）" },
};

export function galleryFileError(
	files: readonly File[],
	category: GalleryCategory,
	limitBytes: number,
): string | null {
	if (files.length !== 1) return "ファイルを1つ選択してください。";
	const file = files[0];
	if (!file) return "ファイルを1つ選択してください。";
	const allowed = galleryFileTypes[category].accept.split(",");
	if (
		!allowed.includes(file.type) &&
		!(
			category === "text" &&
			file.name.toLowerCase().endsWith(".txt") &&
			!file.type
		)
	) {
		return `${galleryFileTypes[category].label} のファイルを選択してください。`;
	}
	if (file.size === 0) return "空のファイルは登録できません。";
	if (file.size > limitBytes) return "ファイルが設定された上限を超えています。";
	return null;
}

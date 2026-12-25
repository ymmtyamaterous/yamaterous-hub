import { env } from "@better-t-app/env/web";

export const galleryCategories = ["image", "video", "audio", "text"] as const;
export type GalleryCategory = (typeof galleryCategories)[number];
export const galleryLabels: Record<GalleryCategory, string> = {
	image: "画像",
	video: "動画",
	audio: "音声",
	text: "テキスト",
};

export type GalleryItem = {
	id: string;
	title: string;
	category: GalleryCategory;
	mimeType: string;
	sizeBytes: number;
	thumbnailSizeBytes: number;
	isPublished: boolean;
	createdAt: string;
};

export type GallerySettings = {
	imageLimitBytes: number;
	videoLimitBytes: number;
	audioLimitBytes: number;
	textLimitBytes: number;
};

export type GalleryManagement = {
	items: GalleryItem[];
	totals: Record<GalleryCategory, number>;
	totalBytes: number;
	settings: GallerySettings;
};

export function galleryFileUrl(id: string) {
	return `${env.VITE_SERVER_URL}/api/gallery/${encodeURIComponent(id)}/file`;
}

export function galleryThumbnailUrl(id: string) {
	return `${env.VITE_SERVER_URL}/api/gallery/${encodeURIComponent(id)}/thumbnail`;
}

export async function galleryRequest<T>(
	path: string,
	init?: RequestInit,
): Promise<T> {
	const response = await fetch(`${env.VITE_SERVER_URL}/api/gallery${path}`, {
		...init,
		credentials: "include",
	});
	if (!response.ok) {
		const body = (await response.json().catch(() => null)) as {
			error?: string;
		} | null;
		throw new Error(
			body?.error ?? `リクエストに失敗しました (${response.status})`,
		);
	}
	return response.json() as Promise<T>;
}

export function formatBytes(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KiB", "MiB", "GiB", "TiB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value.toFixed(2)} ${units[unit]}`;
}

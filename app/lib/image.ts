/** Reduz uma imagem (arquivo ou colada) a um JPEG de até `max` px, em data URL: leve para o histórico e para o modelo. */
export async function imageToDataUrl(file: Blob, max = 1024): Promise<string> {
	const bmp = await createImageBitmap(file);
	const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(bmp.width * scale);
	canvas.height = Math.round(bmp.height * scale);
	const ctx = canvas.getContext("2d")!;
	ctx.fillStyle = "#fff"; // PNG transparente vira fundo branco no JPEG
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
	return canvas.toDataURL("image/jpeg", 0.8);
}

/** Imagens presentes numa colagem/soltura. */
export const imagesFrom = (files?: FileList | File[] | null) => [...(files ?? [])].filter((f) => f.type.startsWith("image/"));

export interface ImageAttachment { name: string; url: string; size: number; contentType: string | null }

export function imageType(attachment: ImageAttachment): string | undefined {
  const type = attachment.contentType?.split(';')[0]?.toLowerCase();
  if (type && ['image/png', 'image/jpeg', 'image/webp'].includes(type)) return type;
  if (type && type !== 'application/octet-stream') return undefined;
  const extension = attachment.name.split('.').at(-1)?.toLowerCase();
  return extension === 'png' ? 'image/png' : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : extension === 'webp' ? 'image/webp' : undefined;
}

export async function downloadImage(attachment: ImageAttachment, maxBytes: number, timeout: number, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  if (attachment.size > maxBytes) throw new Error('Image exceeds configured size limit.');
  const url = new URL(attachment.url);
  if (url.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) || url.port || url.username || url.password) {
    throw new Error('Invalid Discord attachment URL.');
  }
  const response = await fetcher(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('Attachment download failed.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('Image exceeds configured size limit.');
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) throw new Error('Image exceeds configured size limit.');
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  if (size === 0) throw new Error('Image is empty.');
  return Buffer.concat(chunks, size);
}

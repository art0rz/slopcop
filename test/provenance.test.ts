import { describe, expect, it, vi } from 'vitest';
import { downloadImage } from '../src/download.js';
import { formatResult, resultSchema, createChecker } from '../src/provenance.js';
const result = resultSchema.parse({ object: 'content_provenance_check', created_at: 1, results: [
  { type: 'c2pa', outcome: 'not_detected', validation_state: 'invalid', issuer: null, model: null, generated_at: null },
  { type: 'synthid', outcome: 'detected', model: null, generated_at: null },
] });
const attachment = { name: 'image.png', contentType: 'image/png', size: 3, url: 'https://cdn.discordapp.com/attachments/1/2/image.png' };
describe('downloads', () => {
  it('rejects external hosts without making requests', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(downloadImage({ ...attachment, url: 'https://example.com/x' }, 10, 1000, fetcher)).rejects.toThrow('Invalid Discord');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('enforces the actual byte limit without content-length', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(new Uint8Array(11)));
    await expect(downloadImage(attachment, 10, 1000, fetcher)).rejects.toThrow('size limit');
  });
  it('returns original bytes and disables redirects', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(bytes));
    expect(await downloadImage(attachment, 10, 1000, fetcher)).toEqual(Buffer.from(bytes));
    expect(fetcher).toHaveBeenCalledWith(new URL(attachment.url), expect.objectContaining({ redirect: 'error' }));
  });
});

it('uploads multipart image bytes to the documented endpoint', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } })));
  vi.stubGlobal('fetch', fetcher);
  try {
    await expect(createChecker('test-key', 1000)(new Uint8Array([1,2,3]), 'image.png', 'image/png')).resolves.toEqual(result);
    const call = fetcher.mock.calls.find(([url]) => url === 'https://api.openai.com/v1/content_provenance_checks');
    expect(call?.[0]).toBe('https://api.openai.com/v1/content_provenance_checks');
    const body = call?.[1]?.body;
    expect(body).toBeInstanceOf(FormData);
    if (!(body instanceof FormData)) throw new Error('Expected multipart form');
    const file = body.get('file');
    expect(file).toBeInstanceOf(File);
    if (!(file instanceof File)) throw new Error('Expected file');
    expect(file.type).toBe('image/png');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1,2,3]));
  } finally { vi.unstubAllGlobals(); }
});

  it('preserves independent signal outcomes and avoids authenticity claims', () => {
    const text = formatResult('@everyone', result);
    expect(text).toContain('C2PA: not detected (credentials: invalid)');
    expect(text).toContain('SynthID: detected');
    expect(text).toContain('does not prove');
    expect(text).not.toContain('@everyone');
  });

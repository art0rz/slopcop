import OpenAI, { toFile } from 'openai';
import { z } from 'zod';

const common = {
  outcome: z.enum(['detected', 'not_detected']),
  model: z.string().nullable(),
  generated_at: z.string().nullable(),
};
export const resultSchema = z.object({
  object: z.literal('content_provenance_check'),
  created_at: z.number(),
  results: z.array(z.discriminatedUnion('type', [
    z.object({ ...common, type: z.literal('c2pa'), issuer: z.string().nullable(), validation_state: z.enum(['trusted', 'valid', 'invalid', 'not_present']) }),
    z.object({ ...common, type: z.literal('synthid') }),
  ])).min(1),
});
export type ProvenanceResult = z.infer<typeof resultSchema>;

export function createChecker(apiKey: string, timeout: number) {
  const client = new OpenAI({ apiKey, timeout, maxRetries: 2 });
  return async (bytes: Uint8Array, name: string, type: string): Promise<ProvenanceResult> => {
    const file = await toFile(bytes, name, { type });
    const result: unknown = await client.contentProvenanceChecks.create({ file });
    return resultSchema.parse(result);
  };
}

export function describeFailure(error: unknown): string {
  if (error instanceof OpenAI.APIError) {
    switch (error.status) {
      case 400: return 'The API rejected this image (unsupported, malformed, or blocked).';
      case 401: case 403: return 'OpenAI authentication or permission failed; contact the bot operator.';
      case 404: return 'Content provenance is unavailable for this OpenAI organization.';
      case 429: return 'OpenAI rate limit reached; try again later.';
      default: return 'The provenance service is temporarily unavailable.';
    }
  }
  return 'Could not download or verify this image.';
}

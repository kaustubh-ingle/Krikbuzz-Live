import { Injectable } from '@nestjs/common';

export interface ModerationResult {
  flagged: boolean;
  reason?: string;
}

export class ModerationUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModerationUnavailableError';
  }
}

const LOCAL_ABUSE_TERMS = [
  'idiot',
  'moron',
  'stupid',
  'shut up',
  'kill yourself',
];

@Injectable()
export class ModerationService {
  async moderate(text: string): Promise<ModerationResult> {
    const endpoint = process.env.MODERATION_PROVIDER_URL;

    if (!endpoint) {
      const normalized = text.toLowerCase();
      const term = LOCAL_ABUSE_TERMS.find((candidate) =>
        normalized.includes(candidate),
      );

      return term
        ? { flagged: true, reason: 'abusive language' }
        : { flagged: false };
    }

    const timeoutMs = Number(process.env.AI_REQUEST_TIMEOUT_MS ?? 3_000);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
      };
      const apiKey = process.env.MODERATION_PROVIDER_API_KEY;

      if (apiKey) {
        headers.authorization = `Bearer ${apiKey}`;
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`moderation provider returned ${response.status}`);
      }

      const payload = (await response.json()) as {
        flagged?: unknown;
        reason?: unknown;
      };

      if (typeof payload.flagged !== 'boolean') {
        throw new Error('moderation provider returned an invalid response');
      }

      return {
        flagged: payload.flagged,
        reason: typeof payload.reason === 'string' ? payload.reason : undefined,
      };
    } catch (error) {
      throw new ModerationUnavailableError(
        error instanceof Error ? error.message : 'moderation provider failed',
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

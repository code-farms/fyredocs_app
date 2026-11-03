/// <reference types="jest" />
import { ApiHttpError, errorFromEnvelope } from '../client';

describe('errorFromEnvelope', () => {
  it('keeps the envelope code so humanizeJobFailure can resolve it', () => {
    const r = errorFromEnvelope(
      { success: false, error: { code: 'AI_QUOTA_EXCEEDED', details: 'monthly quota used' } },
      'fallback',
    );
    expect(r).toEqual({ message: 'monthly quota used', code: 'AI_QUOTA_EXCEEDED' });
  });

  it('falls back through message shapes and omits a missing code', () => {
    expect(errorFromEnvelope({ error: 'plain' }, 'f')).toEqual({ message: 'plain' });
    expect(errorFromEnvelope({ message: 'top' }, 'f')).toEqual({ message: 'top' });
    expect(errorFromEnvelope(null, 'f')).toEqual({ message: 'f' });
  });

  it('ApiHttpError carries the code', () => {
    const e = new ApiHttpError('m', 429, 'AI_QUOTA_EXCEEDED');
    expect(e.code).toBe('AI_QUOTA_EXCEEDED');
    expect(new ApiHttpError('m', 500).code).toBeUndefined();
  });
});

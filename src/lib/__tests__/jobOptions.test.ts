/**
 * normalizeOptions is the app half of the options contract with
 * job-service's validateToolOptions — these tests pin the wire keys and the
 * drop/throw behavior for the Phase 4 tools. Backend-side twins live in
 * job-service/handlers/tool_options_test.go.
 */

import { normalizeOptions } from '@/lib/jobOptions';
import type { ToolOptions } from '@/types';

const norm = (toolId: Parameters<typeof normalizeOptions>[0], options: unknown) =>
  normalizeOptions(toolId, options as ToolOptions);

describe('normalizeOptions: pdf-metadata', () => {
  it('trims fields and drops empty ones', () => {
    expect(
      norm('pdf-metadata', { title: '  Annual Report ', author: '', subject: '   ', keywords: 'a, b' })
    ).toEqual({ title: 'Annual Report', keywords: 'a, b' });
  });

  it('throws when every field is empty after trim', () => {
    expect(() => norm('pdf-metadata', { title: ' ', author: '' })).toThrow(/at least one/i);
  });

  it('passes all four fields through under the backend key names', () => {
    expect(norm('pdf-metadata', { title: 't', author: 'a', subject: 's', keywords: 'k' })).toEqual({
      title: 't',
      author: 'a',
      subject: 's',
      keywords: 'k',
    });
  });
});

describe('normalizeOptions: flatten-pdf', () => {
  it('never sends options — the gs flag set is fixed server-side', () => {
    expect(norm('flatten-pdf', undefined)).toBeUndefined();
    expect(norm('flatten-pdf', {})).toBeUndefined();
  });
});

describe('normalizeOptions: scan-to-pdf margin', () => {
  it("sends margin only when it isn't 'none'", () => {
    expect(norm('scan-to-pdf', { pageSize: 'a4', margin: 'normal' })).toEqual({
      pageSize: 'a4',
      margin: 'normal',
    });
    expect(norm('scan-to-pdf', { pageSize: 'a4', margin: 'none' })).toEqual({ pageSize: 'a4' });
  });

  it('margin alone still produces a payload (auto pageSize omitted)', () => {
    expect(norm('scan-to-pdf', { pageSize: 'auto', margin: 'small' })).toEqual({ margin: 'small' });
  });
});

describe('normalizeOptions: pdf-to-image', () => {
  it('always sends explicit format and dpi (backend contract keys)', () => {
    expect(norm('pdf-to-image', {})).toEqual({ format: 'png', dpi: '150' });
    expect(norm('pdf-to-image', { format: 'tiff', dpi: '300' })).toEqual({
      format: 'tiff',
      dpi: '300',
    });
    expect(norm('pdf-to-image', { format: 'jpg' })).toEqual({ format: 'jpg', dpi: '150' });
  });
});

describe('normalizeOptions: sign-pdf', () => {
  it('requires a signature and defaults position/page', () => {
    expect(() => norm('sign-pdf', { position: 'br' })).toThrow(/signature/i);
    expect(
      norm('sign-pdf', { signatureData: 'data:image/png;base64,abc', position: '', page: undefined })
    ).toEqual({ signatureData: 'data:image/png;base64,abc', position: 'br', page: 0 });
    expect(
      norm('sign-pdf', { signatureData: 'data:image/png;base64,abc', position: 'tl', page: 3 })
    ).toEqual({ signatureData: 'data:image/png;base64,abc', position: 'tl', page: 3 });
  });
});

describe('normalizeOptions: compress', () => {
  it("defaults quality to 'medium' (a real backend preset)", () => {
    expect(norm('compress', {})).toEqual({ quality: 'medium' });
    expect(norm('compress', { quality: 'high' })).toEqual({ quality: 'high' });
  });
});

describe('normalizeOptions: image-to-pdf', () => {
  it('the server payload stays undefined — Phase 14 options are on-device only', () => {
    expect(norm('image-to-pdf', {})).toBeUndefined();
    expect(
      norm('image-to-pdf', { pageSize: 'legal', margin: 'large', orientation: 'landscape', quality: 'max' })
    ).toBeUndefined();
  });
});

describe('normalizeOptions: password-protect', () => {
  const DEFAULTS = {
    allowPrint: true,
    allowCopy: false,
    allowModify: false,
    allowAnnotate: false,
    allowAssemble: false,
  };

  it('requires a password and emits the legacy shape with explicit permissions', () => {
    expect(() => norm('password-protect', {})).toThrow(/password/i);
    expect(norm('password-protect', { password: 'hunter2' })).toEqual({
      password: 'hunter2',
      permissions: DEFAULTS,
    });
  });

  it('a collected confirmation must match (mismatch was silently ignored pre-Phase 14)', () => {
    expect(() => norm('password-protect', { password: 'abcd', confirmPassword: 'bcde' })).toThrow(/match/i);
    expect(norm('password-protect', { password: 'abcd', confirmPassword: 'abcd' })).toEqual({
      password: 'abcd',
      permissions: DEFAULTS,
    });
  });

  it('enforces the backend 4–128 length bounds on both passwords', () => {
    expect(() => norm('password-protect', { password: 'abc' })).toThrow(/4/);
    expect(() => norm('password-protect', { password: 'x'.repeat(129) })).toThrow(/128/);
    expect(() => norm('password-protect', { password: 'abcd', ownerPassword: 'abc' })).toThrow(/Permissions password/);
  });

  it('a permissions password switches to the split shape — never both styles', () => {
    const out = norm('password-protect', {
      password: 'open1234',
      ownerPassword: 'admin1234',
      permissions: { ...DEFAULTS, allowCopy: true },
    });
    expect(out).toEqual({
      userPassword: 'open1234',
      ownerPassword: 'admin1234',
      permissions: { ...DEFAULTS, allowCopy: true },
    });
  });

  it('explicit permissions pass through unchanged in the legacy shape', () => {
    expect(
      norm('password-protect', { password: 'abcd', permissions: { ...DEFAULTS, allowPrint: false } })
    ).toEqual({ password: 'abcd', permissions: { ...DEFAULTS, allowPrint: false } });
  });
});

describe('normalizeOptions: scan-to-pdf clean-up and curved crop (Phase 23 §4)', () => {
  const corners = { tl: { x: 0.1, y: 0.1 }, tr: { x: 0.9, y: 0.1 }, br: { x: 0.9, y: 0.9 }, bl: { x: 0.1, y: 0.9 } };
  const edgeMids = { top: { x: 0.5, y: 0.15 }, right: { x: 0.9, y: 0.5 }, bottom: { x: 0.5, y: 0.9 }, left: { x: 0.1, y: 0.5 } };

  it('sends only true clean-up flags, rebuilt (job-service rejects unknown keys)', () => {
    const out = norm('scan-to-pdf', {
      pages: [{ cleanup: { shadows: true, glare: false, fingers: true, bogus: true } as never }],
    });
    expect(out).toEqual({ pages: [{ cleanup: { shadows: true, fingers: true } }] });
  });

  it('sends edgeMids only alongside corners', () => {
    expect(norm('scan-to-pdf', { pages: [{ corners, edgeMids }] })).toEqual({ pages: [{ corners, edgeMids }] });
    expect(norm('scan-to-pdf', { pages: [{ edgeMids }] })).toBeUndefined();
  });

  it('omits pages entirely when no page has work', () => {
    expect(norm('scan-to-pdf', { pages: [{ cleanup: { shadows: false } }, {}] })).toBeUndefined();
  });
});

describe('normalizeOptions: pdf-to-ppt', () => {
  it('sends the mode, defaulting to editable', () => {
    expect(normalizeOptions('pdf-to-ppt', { mode: 'image' } as ToolOptions)).toEqual({ mode: 'image' });
    expect(normalizeOptions('pdf-to-ppt', { mode: 'editable' } as ToolOptions)).toEqual({ mode: 'editable' });
    expect(normalizeOptions('pdf-to-ppt', {} as ToolOptions)).toEqual({ mode: 'editable' });
  });

  it('never forwards an unknown mode (the server would 400)', () => {
    expect(normalizeOptions('pdf-to-ppt', { mode: 'video' } as unknown as ToolOptions)).toEqual({ mode: 'editable' });
  });
});

describe('normalizeOptions: unlock-pdf', () => {
  it('passes a supplied password through', () => {
    expect(norm('unlock-pdf', { password: 'open1234' })).toEqual({ password: 'open1234' });
  });

  it('builds with an empty password (owner-only restriction removal) instead of throwing', () => {
    expect(norm('unlock-pdf', {})).toEqual({ password: '' });
    expect(norm('unlock-pdf', { password: '' })).toEqual({ password: '' });
  });
});

describe('normalizeOptions: add-page-numbers position (M2.3)', () => {
  it('sends the server anchor, mapping the long names older builds saved', () => {
    const pos = (position?: string) =>
      (normalizeOptions('add-page-numbers', { position } as unknown as ToolOptions) as { position: string }).position;
    expect(pos('br')).toBe('br');
    expect(pos('bottom-right')).toBe('br');
    expect(pos('top-center')).toBe('tc');
    expect(pos(undefined)).toBe('bc');
    expect(pos('middle')).toBe('bc');
  });
});

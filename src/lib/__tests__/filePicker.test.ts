/**
 * The pick handler runs every fresh selection through the plan limits: an
 * over-limit pick raises an Alert naming the limit and adds nothing.
 */
import { Alert } from 'react-native';

import type { PlanLimits } from '@/api/authClient';
import { admitPickedFiles } from '../filePicker';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({}));

const MB = 1024 * 1024;
const GUEST: PlanLimits = { name: 'guest', maxFileSizeMb: 20, maxFilesPerJob: 5, maxJobInputMb: 100, retentionDays: 1 };
const tool = { maxFiles: 20 };
const file = (name: string, mb: number) => ({ uri: `file:///${name}`, name, size: mb * MB, mimeType: 'application/pdf' });

let alertSpy: jest.SpyInstance;
beforeEach(() => {
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

describe('admitPickedFiles', () => {
  it('rejects an oversize file with an Alert and adds nothing', () => {
    const accepted = admitPickedFiles({
      limits: GUEST,
      tool,
      existing: [],
      incoming: [file('ok.pdf', 1), file('huge.pdf', 21)],
    });
    expect(accepted).toEqual([]);
    expect(alertSpy).toHaveBeenCalledWith('File too large', expect.stringContaining('20 MB'));
  });

  it('alerts instead of silently slicing an over-count selection', () => {
    const incoming = Array.from({ length: 6 }, (_, i) => file(`f${i}.pdf`, 1));
    expect(admitPickedFiles({ limits: GUEST, tool, existing: [], incoming })).toEqual([]);
    expect(alertSpy).toHaveBeenCalledWith('Too many files', expect.stringContaining('up to 5 files'));
  });

  it('passes a valid pick through without an Alert', () => {
    const incoming = [file('a.pdf', 20)];
    expect(admitPickedFiles({ limits: GUEST, tool, existing: [], incoming })).toEqual(incoming);
    expect(alertSpy).not.toHaveBeenCalled();
  });
});

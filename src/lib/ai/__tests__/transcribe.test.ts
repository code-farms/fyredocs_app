/// <reference types="jest" />
import { estimateTranscribe, TranscribeCancelled, transcribeDocument } from '../transcribe';

// jest.mock calls are hoisted above the import by babel-jest.
jest.mock('@/api/aiApi', () => ({ postTranscribe: jest.fn() }));
jest.mock('../extractRun', () => ({ pageImageForAi: jest.fn() }));


const doc = { fileType: 'pdf', filePath: 'docs/x.pdf' };

describe('transcribeDocument', () => {
  it('sends two pages per request and keeps page alignment', async () => {
    const send = jest.fn(async ({ images }: { images: string[] }) => images.map((i) => `text of ${i}`));
    const render = jest.fn(async (_d: unknown, p: number) => `img${p}`);
    const progress: number[] = [];
    const out = await transcribeDocument(doc, [0, 1, 2], { send, render, language: 'hin', onProgress: (d) => progress.push(d) });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toEqual({ images: ['img0', 'img1'], language: 'hin' });
    expect(out.split('\f')).toEqual(['text of img0', 'text of img1', 'text of img2']);
    expect(progress).toEqual([2, 3]);
  });

  it('leaves an empty slot for a page that fails to render', async () => {
    const send = jest.fn(async ({ images }: { images: string[] }) => images.map(() => 'ok'));
    const render = jest.fn(async (_d: unknown, p: number) => (p === 1 ? null : `img${p}`));
    const out = await transcribeDocument(doc, [0, 1, 2], { send, render });
    expect(out.split('\f')).toEqual(['ok', '', 'ok']);
    expect(send.mock.calls[0][0].images).toEqual(['img0']);
  });

  it('covers only the selected pages of a range', async () => {
    const send = jest.fn(async () => ['five']);
    const out = await transcribeDocument(doc, [4], { send, render: async () => 'img' });
    expect(out.split('\f')).toEqual(['', '', '', '', 'five']);
  });

  it('stops between requests when cancelled and passes server errors through', async () => {
    let calls = 0;
    const send = jest.fn(async () => {
      calls++;
      return ['a', 'b'];
    });
    await expect(
      transcribeDocument(doc, [0, 1, 2, 3], { send, render: async () => 'img', isCancelled: () => calls >= 1 }),
    ).rejects.toBeInstanceOf(TranscribeCancelled);
    expect(calls).toBe(1);
    const failing = jest.fn(async () => {
      throw Object.assign(new Error('quota'), { code: 'AI_QUOTA_EXCEEDED' });
    });
    await expect(transcribeDocument(doc, [0], { send: failing, render: async () => 'img' })).rejects.toMatchObject({
      code: 'AI_QUOTA_EXCEEDED',
    });
  });

  it('estimates the way the server reserves', () => {
    expect(estimateTranscribe(3)).toBe(3 * 1500 + 2 * 4096);
  });
});

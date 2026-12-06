/**
 * Pins the one-active-job behaviour: a create answered with 429
 * JOB_IN_PROGRESS waits (showing "Waiting for your other file to finish")
 * and retries instead of failing; cancel stops the wait; other create
 * errors surface the sentence for their backend code.
 */
import { act, renderHook } from '@testing-library/react-native';

import { ApiHttpError } from '@/api/client';
import { BUSY_RETRY_MS, useJob, WAITING_ON_SERVER_STEP } from '../useJob';

const mockApiJson = jest.fn();
const mockApiRequest = jest.fn();
jest.mock('@/api/client', () => {
  const actual = jest.requireActual('@/api/client');
  return {
    ...actual,
    apiJson: (...a: unknown[]) => mockApiJson(...a),
    apiRequest: (...a: unknown[]) => mockApiRequest(...a),
  };
});
jest.mock('@/auth/authContext', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
jest.mock('@/lib/activity/track', () => ({ trackActivity: jest.fn() }));
jest.mock('@/api/documentsApi', () => ({ setJobWorkspaceHint: jest.fn() }));
jest.mock('@/context/ActiveOrgContext', () => ({ getActiveOrgId: () => null }));

const busy = () => new ApiHttpError('Your previous file is still processing.', 429, 'JOB_IN_PROGRESS');
const created = { data: { id: 'job-1', status: 'queued', progress: 0 } };

describe('useJob: JOB_IN_PROGRESS', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockApiJson.mockReset();
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue({ data: { id: 'job-1', status: 'processing', progress: 10 } });
  });
  afterEach(() => jest.useRealTimers());

  it('waits and retries instead of failing', async () => {
    mockApiJson.mockRejectedValueOnce(busy()).mockResolvedValueOnce(created);
    const onError = jest.fn();
    const { result } = renderHook(() => useJob({ onError }));

    await act(async () => {
      result.current.createJob('compress', ['up1'], {} as never);
    });
    expect(result.current.job?.progress.currentStep).toBe(WAITING_ON_SERVER_STEP);
    expect(result.current.job?.state).toBe('pending');

    await act(async () => {
      jest.advanceTimersByTime(BUSY_RETRY_MS);
    });
    expect(mockApiJson).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.job?.id).toBe('job-1');
  });

  it('cancel stops the waiting loop', async () => {
    mockApiJson.mockRejectedValue(busy());
    const onError = jest.fn();
    const { result } = renderHook(() => useJob({ onError }));

    await act(async () => {
      result.current.createJob('compress', ['up1'], {} as never);
    });
    act(() => result.current.cancelJob());
    await act(async () => {
      jest.advanceTimersByTime(BUSY_RETRY_MS * 3);
    });
    expect(mockApiJson).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('cancel of a running job asks the server to stop it (POST /cancel)', async () => {
    mockApiJson.mockResolvedValueOnce(created);
    const { result } = renderHook(() => useJob({}));

    await act(async () => {
      result.current.createJob('compress', ['up1'], {} as never);
    });
    act(() => result.current.cancelJob());
    expect(mockApiRequest).toHaveBeenCalledWith(expect.stringMatching(/\/job-1\/cancel$/), { method: 'POST' });
    expect(result.current.job?.error?.code).toBe('CANCELLED');
  });

  it('other create errors use the sentence for their code', async () => {
    mockApiJson.mockRejectedValue(new ApiHttpError('Too many requests', 429, 'RATE_LIMIT_EXCEEDED'));
    const onError = jest.fn();
    const { result } = renderHook(() => useJob({ onError }));

    await act(async () => {
      result.current.createJob('compress', ['up1'], {} as never);
    });
    expect(onError).toHaveBeenCalledWith("You're going a bit fast — wait a moment and try again.");
    expect(result.current.job?.error?.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});

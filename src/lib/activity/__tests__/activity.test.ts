import {
  SESSION_GAP_MS,
  __resetSessionForTests,
  backoffMinutes,
  buildMetadata,
  getSessionId,
  groupByDay,
  nextAttemptAt,
  onAppStateChange,
} from '../engine';
import { isServerEvent, LOCAL_EVENTS, SERVER_EVENTS } from '../events';
import { describeEvent, describeTarget } from '../labels';
import {
  buildActivityFeed,
  buildDocActivity,
  buildEnqueueOutbox,
  buildInsertActivity,
  buildListDueOutbox,
  buildOutboxFailure,
  buildPruneActivityByAge,
  buildPruneActivityByCount,
  buildPurgeActivityForDoc,
} from '@/lib/library/queryBuilder';
import { MIGRATIONS, LATEST_VERSION } from '@/lib/library/schema';

describe('schema v8 (activity)', () => {
  it('appends the activity migration without touching shipped ones', () => {
    expect(MIGRATIONS).toHaveLength(LATEST_VERSION);
    const v8 = MIGRATIONS[7];
    expect(v8).toContain('CREATE TABLE activity_log');
    expect(v8).toContain('CREATE TABLE activity_outbox');
    expect(v8).toContain('idx_activity_doc');
    expect(v8).toContain('idx_outbox_pending');
    // No FK on doc_id — deletion goes through purgeActivityForDoc, and an
    // orphan row must render, not fail.
    expect(v8).not.toContain('REFERENCES documents');
  });
});

describe('session engine', () => {
  beforeEach(() => __resetSessionForTests());

  it('mints one id and keeps it while foregrounded', () => {
    const a = getSessionId(1000);
    expect(getSessionId(2000)).toBe(a);
  });

  it('keeps the session across a short background hop', () => {
    const a = getSessionId(1000);
    onAppStateChange('background', 5000);
    onAppStateChange('active', 5000 + SESSION_GAP_MS - 1);
    expect(getSessionId()).toBe(a);
  });

  it('mints a new session after a long background gap', () => {
    const a = getSessionId(1000);
    onAppStateChange('background', 5000);
    onAppStateChange('active', 5000 + SESSION_GAP_MS + 1);
    expect(getSessionId()).not.toBe(a);
  });

  it('treats inactive like background (iOS app-switcher)', () => {
    const a = getSessionId(1000);
    onAppStateChange('inactive', 5000);
    onAppStateChange('active', 5000 + SESSION_GAP_MS + 1);
    expect(getSessionId()).not.toBe(a);
  });
});

describe('buildMetadata (whitelist)', () => {
  it('keeps whitelisted scalar keys only', () => {
    const json = buildMetadata({
      fileSize: 123,
      language: 'en',
      title: 'SECRET NAME',      // not whitelisted
      content: 'document text',  // not whitelisted
      pageCount: { deep: true }, // whitelisted key, non-scalar value
    });
    expect(json).not.toBeNull();
    const parsed = JSON.parse(json as string);
    expect(parsed).toEqual({ fileSize: 123, language: 'en' });
  });

  it('returns null when nothing survives', () => {
    expect(buildMetadata({ title: 'x' })).toBeNull();
    expect(buildMetadata(undefined)).toBeNull();
  });
});

describe('groupByDay', () => {
  const now = new Date('2026-08-17T15:00:00').getTime();
  const at = (iso: string) => ({ occurredAt: new Date(iso).getTime() });

  it('buckets Today / Yesterday / dated groups in input order', () => {
    const groups = groupByDay(
      [at('2026-08-17T12:00:00'), at('2026-08-16T09:00:00'), at('2026-08-01T10:00:00')],
      now
    );
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', groups[2].label]);
    expect(groups[2].label).not.toBe('Yesterday');
    expect(groups.every((g) => g.items.length === 1)).toBe(true);
  });

  it('groups multiple same-day rows together', () => {
    const groups = groupByDay([at('2026-08-17T12:00:00'), at('2026-08-17T08:00:00')], now);
    expect(groups).toHaveLength(1);
    expect(groups[0].items).toHaveLength(2);
  });
});

describe('outbox backoff', () => {
  it('doubles per attempt and caps at 60 minutes', () => {
    expect(backoffMinutes(1)).toBe(2);
    expect(backoffMinutes(2)).toBe(4);
    expect(backoffMinutes(5)).toBe(32);
    expect(backoffMinutes(6)).toBe(60);
    expect(backoffMinutes(12)).toBe(60);
  });

  it('nextAttemptAt is now + backoff', () => {
    expect(nextAttemptAt(1, 0)).toBe(2 * 60_000);
  });
});

describe('events catalog', () => {
  it('separates local-only from server-bound events', () => {
    expect(isServerEvent(SERVER_EVENTS.jobStarted)).toBe(true);
    expect(isServerEvent(LOCAL_EVENTS.documentOpened)).toBe(false);
    expect(isServerEvent(LOCAL_EVENTS.annotationSaved)).toBe(false);
  });
});

describe('labels', () => {
  it('describes known events and falls back to the raw type', () => {
    expect(describeEvent({ eventType: 'document.renamed', status: 'success' })).toBe('Renamed');
    expect(describeEvent({ eventType: 'job.completed', status: 'failed' })).toContain('failed');
    expect(describeEvent({ eventType: 'future.event', status: 'success' })).toBe('future.event');
  });

  it('distinguishes no-document rows from deleted documents', () => {
    expect(describeTarget({ docId: null, docTitle: undefined })).toBeNull();
    expect(describeTarget({ docId: 'd1', docTitle: null })).toBe('Deleted document');
    expect(describeTarget({ docId: 'd1', docTitle: 'Invoice.pdf' })).toBe('Invoice.pdf');
  });
});

describe('activity SQL builders', () => {
  it('insert binds every column in order', () => {
    const { sql, params } = buildInsertActivity({
      id: 'a1',
      eventType: 'document.opened',
      docId: 'd1',
      occurredAt: 42,
    });
    expect(sql).toContain('INSERT INTO activity_log');
    expect(params).toEqual(['a1', 'document.opened', 'd1', null, null, 'success', null, null, 42]);
  });

  it('feed joins the title and applies the hidden-subtree exclusion', () => {
    const { sql, params } = buildActivityFeed(200);
    expect(sql).toContain('d.name AS doc_title');
    expect(sql).toContain('LEFT JOIN documents d');
    // The three surviving row classes: no doc, deleted doc, visible doc.
    expect(sql).toContain('a.doc_id IS NULL OR d.id IS NULL OR');
    expect(sql).toContain('hidden_tree');
    expect(params).toEqual([200, 0]);
  });

  it('doc timeline filters by doc and orders newest first', () => {
    const { sql, params } = buildDocActivity('d1', 100);
    expect(sql).toContain('WHERE doc_id = ?');
    expect(sql).toContain('ORDER BY occurred_at DESC');
    expect(params).toEqual(['d1', 100]);
  });

  it('purge and prune target the right rows', () => {
    expect(buildPurgeActivityForDoc('d1').params).toEqual(['d1']);
    expect(buildPruneActivityByAge(9).sql).toContain('occurred_at < ?');
    expect(buildPruneActivityByCount(5000).sql).toContain('ORDER BY occurred_at DESC LIMIT ?');
  });

  it('outbox lifecycle SQL is idempotent-safe', () => {
    const enqueue = buildEnqueueOutbox('id1', '{"x":1}', 7);
    expect(enqueue.sql).toContain("'PENDING'");
    const due = buildListDueOutbox(100, 50);
    expect(due.sql).toContain('next_attempt_at IS NULL OR next_attempt_at <= ?');
    const fail = buildOutboxFailure('id1', 999, 8);
    expect(fail.sql).toContain('attempts = attempts + 1');
    expect(fail.sql).toContain("THEN 'FAILED'");
    expect(fail.params).toEqual([999, 8, 'id1']);
  });
});

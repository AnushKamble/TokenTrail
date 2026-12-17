/**
 * Claims a batch of unpublished outbox events using SKIP LOCKED and a time-bounded lease.
 * @param {import('pg').Pool} pool
 * @param {{ leaseSeconds?: number, maxAttempts?: number, batchSize?: number }} [opts]
 */
export async function claimOutboxBatch(
  pool,
  { leaseSeconds = 30, maxAttempts = 5, batchSize = 20 } = {},
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `WITH candidate AS (
         SELECT id
         FROM outbox_events
         WHERE published_at IS NULL
           AND attempts < $1
           AND (lease_until IS NULL OR lease_until < now())
         ORDER BY created_at ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       UPDATE outbox_events o
       SET attempts = o.attempts + 1,
           lease_until = now() + ($3 * interval '1 second')
       FROM candidate
       WHERE o.id = candidate.id
       RETURNING o.id, o.aggregate_type, o.aggregate_id, o.event_type, o.sequence_no, o.payload, o.attempts`,
      [maxAttempts, batchSize, leaseSeconds],
    );
    await client.query('COMMIT');
    return res.rows;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Processes a single claimed outbox event idempotently using processed_outbox_events.
 * Duplicate deliveries of the same event_id execute the consumer at most once.
 *
 * @param {import('pg').Pool} pool
 * @param {{ id: string, event_type: string, payload: unknown }} event
 * @param {{ consumerName?: string, onDeliver?: (event: any) => Promise<void> | void }} [opts]
 * @returns {Promise<{ delivered: boolean, duplicate: boolean }>}
 */
export async function deliverOutboxEventIdempotently(
  pool,
  event,
  { consumerName = 'tokentrail-default-consumer', onDeliver = null } = {},
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const dedupRes = await client.query(
      `INSERT INTO processed_outbox_events (event_id, consumer_name)
       VALUES ($1, $2)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [event.id, consumerName],
    );

    const isNew = dedupRes.rowCount === 1;
    if (isNew && typeof onDeliver === 'function') {
      await onDeliver(event);
    }

    await client.query(
      `UPDATE outbox_events
       SET published_at = now(), lease_until = NULL
       WHERE id = $1`,
      [event.id],
    );

    await client.query('COMMIT');
    return { delivered: isNew, duplicate: !isNew };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Claims and delivers one batch of outbox events.
 */
export async function processOutboxBatch(pool, opts = {}) {
  const batch = await claimOutboxBatch(pool, opts);
  const results = [];
  for (const event of batch) {
    const res = await deliverOutboxEventIdempotently(pool, event, opts);
    results.push({ eventId: event.id, ...res });
  }
  return results;
}

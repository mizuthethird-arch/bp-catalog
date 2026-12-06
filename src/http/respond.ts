import type { Response } from 'express';
import type { Outcome } from '../application/outcome.js';

/** Sends a service outcome: the value with 200, not_found with 404, or the refused change with 422. */
export function respond<T>(res: Response, outcome: Outcome<T>): void {
  if (outcome.kind === 'ok') {
    res.json(outcome.value);
    return;
  }
  if (outcome.kind === 'not_found') {
    res.status(404).json({ error: { code: 'not_found', message: 'Not found' } });
    return;
  }
  if (outcome.kind === 'conflict') {
    res.status(409).json({ error: { code: outcome.code, message: outcome.message } });
    return;
  }
  res.status(422).json({ error: { code: 'validation_error', message: outcome.message } });
}

/** Sends the 422 of a body that does not match the contract. The message is fixed, the input is never echoed. */
export function refuseInvalid(res: Response): void {
  res.status(422).json({ error: { code: 'validation_error', message: 'The request does not match the contract' } });
}

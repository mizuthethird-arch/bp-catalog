import type { StaffIdentity } from '@barpraza/service-kit';
import type { Response } from 'express';
import type { Actor } from '../application/catalog.service.js';

/** The staff member of the request, read from the token that requireStaff verified. */
export const actorOf = (res: Response): Actor => {
  const staff = res.locals.staff as StaffIdentity;
  return { venueId: staff.venueId, userId: staff.userId, requestId: String(res.locals.requestId) };
};

import type { createAuth } from '@barpraza/service-kit';
import type { JobLock } from '../application/ports.js';
import type { CatalogServices } from '../application/services.js';
import type { CsrfOptions } from './csrf.js';

/** What every catalog route needs: the services, the staff guard, the CSRF rules and the venue of the public menu. */
export interface RouteDeps {
  services: CatalogServices;
  auth: Pick<ReturnType<typeof createAuth>, 'requireStaff' | 'requireService'>;
  jobLock: JobLock;
  csrf: CsrfOptions;
  venueId: string;
}

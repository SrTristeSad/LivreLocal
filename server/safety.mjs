// Legacy callers (community, conversation and message queues) keep their
// synchronous contract while the shared repository is migrated to PostgreSQL.
import {createLegacyListingRepository,reportReasons} from './listing-repository.mjs';
export {reportReasons};
export const isBlocked=(db,...args)=>createLegacyListingRepository(db).isBlocked(...args);
export const publicListing=(db,...args)=>createLegacyListingRepository(db).publicListing(...args);
export const blockListing=(db,...args)=>createLegacyListingRepository(db).block(...args);
export const reportListing=(db,...args)=>createLegacyListingRepository(db).report(...args);
export const reviewReport=(db,...args)=>createLegacyListingRepository(db).reviewReport(...args);

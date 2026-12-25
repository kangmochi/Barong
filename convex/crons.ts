import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Periodically clean up expired, unconsumed uploadSessions and orphaned blobs.
crons.interval(
  "cleanup-expired-room-uploads",
  { hours: 1 },
  internal.rooms.cleanupExpiredUploads
);

export default crons;

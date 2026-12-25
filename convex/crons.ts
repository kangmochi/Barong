import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Periodically clean up expired, unconsumed uploadSessions and orphaned blobs.
crons.interval(
  "cleanup-expired-room-uploads",
  { hours: 1 },
  internal.rooms.cleanupExpiredUploads,
  {}
);

// Daily durable-checkpoint reconciliation of denormalized products.voteCount vs votes rows.
crons.interval(
  "reconcile-product-vote-counts",
  { hours: 24 },
  internal.votes.runVoteBackfillAndReconcile,
  {
    maxBatches: 25,
    batchSize: 25,
    maxVotePagesPerRun: 10,
    dryRun: false,
    scheduleContinuation: true,
  }
);

export default crons;

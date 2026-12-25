/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as actions from "../actions.js";
import type * as cache from "../cache.js";
import type * as crons from "../crons.js";
import type * as guestAuth from "../guestAuth.js";
import type * as http from "../http.js";
import type * as pins from "../pins.js";
import type * as rateLimits from "../rateLimits.js";
import type * as rooms from "../rooms.js";
import type * as seed from "../seed.js";
import type * as verifications from "../verifications.js";
import type * as votes from "../votes.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  actions: typeof actions;
  cache: typeof cache;
  crons: typeof crons;
  guestAuth: typeof guestAuth;
  http: typeof http;
  pins: typeof pins;
  rateLimits: typeof rateLimits;
  rooms: typeof rooms;
  seed: typeof seed;
  verifications: typeof verifications;
  votes: typeof votes;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

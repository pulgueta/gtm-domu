/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as criteria from "../criteria.js";
import type * as evaluations from "../evaluations.js";
import type * as http from "../http.js";
import type * as humanLabels from "../humanLabels.js";
import type * as judge from "../judge.js";
import type * as lib_checks from "../lib/checks.js";
import type * as lib_metrics from "../lib/metrics.js";
import type * as restore from "../restore.js";
import type * as seed from "../seed.js";
import type * as transcripts from "../transcripts.js";
import type * as validation from "../validation.js";
import type * as workflows from "../workflows.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  criteria: typeof criteria;
  evaluations: typeof evaluations;
  http: typeof http;
  humanLabels: typeof humanLabels;
  judge: typeof judge;
  "lib/checks": typeof lib_checks;
  "lib/metrics": typeof lib_metrics;
  restore: typeof restore;
  seed: typeof seed;
  transcripts: typeof transcripts;
  validation: typeof validation;
  workflows: typeof workflows;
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

export declare const components: {
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
};

import { z } from "zod";
import { SimulatteClient } from "../client.js";
import type {
  CreatePoolResponse,
  GeneratePersonasResponse,
  Pool,
  PoolGenerationStatus,
} from "../types.js";

export const createPoolSchema = z.object({
  name: z.string().min(1).describe("Human-readable name for this persona pool"),
  market: z
    .string()
    .describe(
      "Target market descriptor (e.g. 'US', 'IN', 'UK SMB decision-makers')"
    ),
  persona_count: z
    .number()
    .int()
    .min(10)
    .max(10000)
    .describe("Number of synthetic personas to generate in this pool"),
  category: z
    .string()
    .optional()
    .describe("Product category for the pool (worker default: 'general')"),
  icp_raw_text: z
    .string()
    .optional()
    .describe("Free-text ICP description (pasted brief, audience notes)"),
  pool_spec: z
    .record(z.unknown())
    .optional()
    .describe(
      "Demographic and psychographic specification for the pool (age, income, lifestyle, attitudes, etc.)"
    ),
  generate: z
    .boolean()
    .optional()
    .describe(
      "Start persona generation right after creating the pool (default true)"
    ),
  domain: z
    .string()
    .optional()
    .describe("Persona-generator domain key for generation (worker default: 'cpg')"),
  business_problem: z
    .string()
    .optional()
    .describe("The business question these personas will be used to answer"),
});

export type CreatePoolInput = z.infer<typeof createPoolSchema>;

export const createPoolTool = {
  name: "simulatte_create_pool",
  description:
    "Create a new synthetic persona pool and start generating its personas. Returns the pool_id (reusable across studies) and the generation status; generation runs in the background — poll it with simulatte_pool_status.",
  inputSchema: createPoolSchema,
};

export async function handleCreatePool(
  client: SimulatteClient,
  input: CreatePoolInput
): Promise<CreatePoolResponse> {
  const { generate = true, domain, business_problem, ...poolFields } = input;

  // Worker POST /pools (CreatePoolRequest, main.py:3377) reads persona_count,
  // category, pool_spec and icp_raw_text, and returns {"pool": {...}}. It only
  // writes the row; generation is a separate call.
  const created = await client.post<{ pool: Pool }>("/pools", poolFields);
  const pool = created.pool;

  if (!generate) {
    return { pool_id: pool.id, pool, generation: null };
  }

  // POST /v1/pools/{id}/generate-personas (main.py:5288, body
  // GeneratePersonasRequest main.py:4160). Omitted fields take the worker's
  // defaults.
  const genBody: Record<string, unknown> = {
    n_personas: input.persona_count,
    market: input.market,
  };
  if (domain) genBody.domain = domain;
  if (business_problem) genBody.business_problem = business_problem;

  try {
    const generation = await client.post<GeneratePersonasResponse>(
      `/v1/pools/${encodeURIComponent(pool.id)}/generate-personas`,
      genBody
    );
    return { pool_id: pool.id, pool, generation };
  } catch (err) {
    // The pool row exists even when generation is refused (e.g. 403 when
    // generation isn't enabled for the workspace), so return its id rather
    // than hiding it behind a thrown error.
    return {
      pool_id: pool.id,
      pool,
      generation: null,
      generation_error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const poolStatusSchema = z.object({
  pool_id: z.string().min(1).describe("ID of the pool to check"),
});

export type PoolStatusInput = z.infer<typeof poolStatusSchema>;

export const poolStatusTool = {
  name: "simulatte_pool_status",
  description:
    "Check persona-generation progress for a pool created with simulatte_create_pool. Status is queued, running, complete or failed.",
  inputSchema: poolStatusSchema,
};

export async function handlePoolStatus(
  client: SimulatteClient,
  input: PoolStatusInput
): Promise<PoolGenerationStatus> {
  // GET /v1/pools/{id}/generation-status (main.py:5403)
  return client.get<PoolGenerationStatus>(
    `/v1/pools/${encodeURIComponent(input.pool_id)}/generation-status`
  );
}

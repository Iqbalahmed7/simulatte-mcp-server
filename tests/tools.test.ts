import { describe, it, expect, vi } from "vitest";
import { runStudySchema, handleRunStudy, SKU_POOL_FIELD } from "../src/tools/run-study.js";
import { getResultsSchema } from "../src/tools/get-results.js";
import { askInsightsSchema } from "../src/tools/ask-insights.js";
import { listPoolsSchema } from "../src/tools/list-pools.js";
import { createPoolSchema, handleCreatePool, handlePoolStatus } from "../src/tools/create-pool.js";
import { depthInterviewSchema } from "../src/tools/depth-interview.js";
import { estimateCostSchema, handleEstimateCost } from "../src/tools/estimate-cost.js";
import type { SimulatteClient } from "../src/client.js";

/** A stand-in client whose post/get resolve to the queued responses in order. */
function fakeClient(...responses: unknown[]) {
  const queue = [...responses];
  const next = async () => {
    const r = queue.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  const post = vi.fn(next);
  const get = vi.fn(next);
  return { client: { post, get } as unknown as SimulatteClient, post, get };
}

// ── simulatte_run_study ─────────────────────────────────────────────────────

describe("runStudySchema", () => {
  it("accepts valid input with required fields only", () => {
    const result = runStudySchema.safeParse({
      sku: "concept-viability",
      inputs: { concept: "A sleep coaching app for parents" },
    });
    expect(result.success).toBe(true);
  });

  it("accepts valid input with all optional fields", () => {
    const result = runStudySchema.safeParse({
      sku: "price-sensitivity",
      inputs: { product: "Premium plan" },
      persona_pool_id: "pool_abc123",
      sample_size: 100,
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown SKU", () => {
    const result = runStudySchema.safeParse({
      sku: "fake-sku",
      inputs: {},
    });
    expect(result.success).toBe(false);
  });

  it("rejects sample_size above 500", () => {
    const result = runStudySchema.safeParse({
      sku: "concept-viability",
      inputs: {},
      sample_size: 501,
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing inputs field", () => {
    const result = runStudySchema.safeParse({ sku: "concept-viability" });
    expect(result.success).toBe(false);
  });

  it("accepts all 25 SKUs", () => {
    const skus = [
      "concept-viability", "claim-credibility", "brand-identity-test",
      "message-resonance", "price-sensitivity", "feature-priority",
      "b2b-committee", "conjoint", "iris-pulse",
      // "polarization-stress-test" folded into PreFlight v2 — task #210 PST-FOLD-001 (2026-06-11)
      "card-sort", "open-end", "ab-backlog",
      "name-test", "founder-positioning", "ad-concept-resonance",
      "depth-interview", "custom-study", "iat", "counterfactual-positioning",
      "personalization-sensitivity", "regulated-claim-preflight",
      "volume-forecast", "brand-tracker", "creative-audit",
    ];
    for (const sku of skus) {
      const result = runStudySchema.safeParse({ sku, inputs: {} });
      expect(result.success, `SKU ${sku} should be valid`).toBe(true);
    }
  });
});

// ── simulatte_get_results ───────────────────────────────────────────────────

describe("getResultsSchema", () => {
  it("accepts valid study_id", () => {
    expect(getResultsSchema.safeParse({ study_id: "study_abc123" }).success).toBe(true);
  });

  it("rejects missing study_id", () => {
    expect(getResultsSchema.safeParse({}).success).toBe(false);
  });
});

// ── simulatte_ask_insights ──────────────────────────────────────────────────

describe("askInsightsSchema", () => {
  it("accepts valid query", () => {
    expect(
      askInsightsSchema.safeParse({ query: "What do parents think about sleep apps?" }).success
    ).toBe(true);
  });

  it("accepts query with top_k", () => {
    expect(
      askInsightsSchema.safeParse({ query: "pricing reactions", top_k: 10 }).success
    ).toBe(true);
  });

  it("rejects empty query", () => {
    expect(askInsightsSchema.safeParse({ query: "" }).success).toBe(false);
  });

  it("rejects top_k above 20", () => {
    expect(askInsightsSchema.safeParse({ query: "test", top_k: 21 }).success).toBe(false);
  });

  it("rejects missing query", () => {
    expect(askInsightsSchema.safeParse({}).success).toBe(false);
  });
});

// ── simulatte_list_pools ────────────────────────────────────────────────────

describe("listPoolsSchema", () => {
  it("accepts empty object", () => {
    expect(listPoolsSchema.safeParse({}).success).toBe(true);
  });
});

// ── simulatte_create_pool ───────────────────────────────────────────────────

describe("createPoolSchema", () => {
  it("accepts valid pool spec", () => {
    const result = createPoolSchema.safeParse({
      name: "US Millennial Parents",
      market: "US",
      persona_count: 200,
      pool_spec: { age_range: [28, 42], has_children: true },
    });
    expect(result.success).toBe(true);
  });

  it("rejects persona_count below 10", () => {
    const result = createPoolSchema.safeParse({ name: "Tiny", market: "US", persona_count: 5 });
    expect(result.success).toBe(false);
  });

  it("rejects persona_count above 10000", () => {
    const result = createPoolSchema.safeParse({ name: "Huge", market: "US", persona_count: 10001 });
    expect(result.success).toBe(false);
  });

  it("rejects missing required fields", () => {
    expect(createPoolSchema.safeParse({ name: "Test" }).success).toBe(false);
  });
});

// Worker: POST /pools (CreatePoolRequest main.py:3377) → {"pool": {...}};
// POST /v1/pools/{id}/generate-personas (GeneratePersonasRequest main.py:4160)
describe("handleCreatePool", () => {
  const input = {
    name: "US Parents",
    market: "US",
    persona_count: 120,
    category: "baby-care",
    icp_raw_text: "Parents of toddlers",
    domain: "cpg",
    business_problem: "Will they switch diaper brands?",
  };

  it("sends persona_count (not size) to POST /pools, then starts generation", async () => {
    const { client, post } = fakeClient(
      { pool: { id: "pool_1", name: "US Parents", market: "US", persona_count: 120 } },
      { job_id: "pool_1", status: "queued" }
    );
    const res = await handleCreatePool(client, input);

    expect(post).toHaveBeenNthCalledWith(1, "/pools", {
      name: "US Parents",
      market: "US",
      persona_count: 120,
      category: "baby-care",
      icp_raw_text: "Parents of toddlers",
    });
    expect(post).toHaveBeenNthCalledWith(2, "/v1/pools/pool_1/generate-personas", {
      n_personas: 120,
      market: "US",
      domain: "cpg",
      business_problem: "Will they switch diaper brands?",
    });
    expect(res.pool_id).toBe("pool_1");
    expect(res.generation?.status).toBe("queued");
  });

  it("skips generation when generate is false", async () => {
    const { client, post } = fakeClient({ pool: { id: "pool_2" } });
    const res = await handleCreatePool(client, { ...input, generate: false });
    expect(post).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ pool_id: "pool_2", generation: null });
  });

  it("still returns the pool_id when generation is refused", async () => {
    const { client } = fakeClient(
      { pool: { id: "pool_3" } },
      new Error("Simulatte API error 403 on POST /v1/pools/pool_3/generate-personas: not enabled")
    );
    const res = await handleCreatePool(client, input);
    expect(res.pool_id).toBe("pool_3");
    expect(res.generation).toBeNull();
    expect(res.generation_error).toMatch(/403/);
  });
});

describe("handlePoolStatus", () => {
  it("polls GET /v1/pools/{id}/generation-status", async () => {
    const { client, get } = fakeClient({ status: "running" });
    const res = await handlePoolStatus(client, { pool_id: "pool_1" });
    expect(get).toHaveBeenCalledWith("/v1/pools/pool_1/generation-status");
    expect(res.status).toBe("running");
  });
});

// Field names verified against each SKU's request model in forge-worker main.py
describe("handleRunStudy pool field", () => {
  const cases: Array<[string, string]> = [
    ["concept-viability", "population_id"],
    ["message-resonance", "persona_pool"],
    ["claim-credibility", "persona_pool"],
    ["feature-priority", "persona_pool"],
    ["price-sensitivity", "persona_pool"],
    ["name-test", "persona_pool"],
    ["ab-backlog", "persona_pool"],
    ["ad-concept-resonance", "persona_pool"],
    ["depth-interview", "persona_pool_id"],
    ["brand-tracker", "target_persona_pool_id"],
  ];

  for (const [sku, field] of cases) {
    it(`${sku} sends the pool as ${field}`, async () => {
      const { client, post } = fakeClient({ study_id: "s1" });
      await handleRunStudy(client, {
        sku: sku as never,
        inputs: { concept: "x" },
        persona_pool_id: "pool_9",
        sample_size: 120,
      });
      const [path, body] = post.mock.calls[0] as [string, Record<string, unknown>];
      expect(path).toBe(`/v1/forge/${sku}`);
      expect(body).toEqual({ concept: "x", [field]: "pool_9", sample_size: 120 });
    });
  }

  it("never sends persona_pool_id to a SKU that reads another field", async () => {
    const { client, post } = fakeClient({ study_id: "s1" });
    await handleRunStudy(client, { sku: "message-resonance", inputs: {}, persona_pool_id: "p" });
    expect(post.mock.calls[0][1]).not.toHaveProperty("persona_pool_id");
  });

  it("maps every SKU in the schema", () => {
    for (const sku of runStudySchema.shape.sku.options) {
      expect(sku in SKU_POOL_FIELD, `${sku} missing from SKU_POOL_FIELD`).toBe(true);
    }
  });
});

// ── simulatte_depth_interview ───────────────────────────────────────────────

describe("depthInterviewSchema", () => {
  it("accepts minimal valid input", () => {
    const result = depthInterviewSchema.safeParse({
      goal: "Understand sleep coaching barriers",
      product_context: "A 12-week AI sleep coach for parents of toddlers",
    });
    expect(result.success).toBe(true);
  });

  it("accepts all fields", () => {
    const result = depthInterviewSchema.safeParse({
      persona_id: "p_abc123",
      persona_pool_id: "pool_xyz",
      goal: "Test brand messaging",
      product_context: "A premium app",
      max_turns: 20,
    });
    expect(result.success).toBe(true);
  });

  it("rejects max_turns above 30", () => {
    const result = depthInterviewSchema.safeParse({
      goal: "Test",
      product_context: "App",
      max_turns: 31,
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing goal", () => {
    expect(depthInterviewSchema.safeParse({ product_context: "App" }).success).toBe(false);
  });
});

// ── simulatte_estimate_cost ─────────────────────────────────────────────────

// Mirrors forge-worker pricing.py: SKU_BUCKET_CREDITS (:231), SKU_BUCKET_MAP
// (:268) and scale_credits (:699) = bucket base + max(0, n - 100).
describe("estimateCostSchema + handleEstimateCost", () => {
  it("accepts valid sku and sample_size", () => {
    expect(estimateCostSchema.safeParse({ sku: "concept-viability", sample_size: 50 }).success).toBe(true);
  });

  it("rejects unknown SKU", () => {
    expect(estimateCostSchema.safeParse({ sku: "invalid-sku" }).success).toBe(false);
  });

  it("rejects custom-study, which has no pricing bucket", () => {
    expect(estimateCostSchema.safeParse({ sku: "custom-study" }).success).toBe(false);
  });

  const buckets: Array<[string, number]> = [
    ["name-test", 2000],
    ["concept-viability", 3500],
    ["message-resonance", 3500],
    ["feature-priority", 3500],
    ["claim-credibility", 3500],
    ["ad-concept-resonance", 5000],
    ["ab-backlog", 5000],
    ["price-sensitivity", 8000],
  ];

  for (const [sku, base] of buckets) {
    it(`${sku}: ${base} at n<=100, +1 per persona above 100`, () => {
      expect(handleEstimateCost({ sku: sku as never, sample_size: 80 }).credits).toBe(base);
      expect(handleEstimateCost({ sku: sku as never, sample_size: 100 }).credits).toBe(base);
      expect(handleEstimateCost({ sku: sku as never, sample_size: 250 }).credits).toBe(base + 150);
    });
  }

  it("prices USD at 0.012 per credit", () => {
    expect(handleEstimateCost({ sku: "concept-viability", sample_size: 150 }).usd_estimate).toBeCloseTo(42.6, 2);
  });

  it("defaults sample_size to the worker endpoint's own default", () => {
    expect(handleEstimateCost({ sku: "claim-credibility" }).credits).toBe(3500); // n=100
    expect(handleEstimateCost({ sku: "feature-priority" }).credits).toBe(3600);  // n=200
    expect(handleEstimateCost({ sku: "ab-backlog" }).credits).toBe(5100);        // n=200
    expect(handleEstimateCost({ sku: "name-test" }).credits).toBe(2050);         // n=150
  });

  it("scales depth-interview by turns from the pulse base", () => {
    expect(handleEstimateCost({ sku: "depth-interview", max_turns: 12 }).credits).toBe(2000);
    expect(handleEstimateCost({ sku: "depth-interview", max_turns: 24 }).credits).toBe(4000);
  });
});

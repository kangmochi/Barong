/**
 * BARONG — Proof-First Smoke Test
 * Verifies live API connectivity for Mistral Vision, Firecrawl, and Anchor Browser.
 * Run with: `npm run smoke-test`
 */
import * as fs from "node:fs";
import * as path from "node:path";

async function checkMistralVision() {
  const key = process.env.MISTRAL_API_KEY;
  const model = process.env.MISTRAL_VISION_MODEL || "mistral-small-latest";
  if (!key) return { name: "Mistral Vision", status: "SKIP", detail: "MISTRAL_API_KEY not set in .env.local" };

  try {
    const imgPath = path.resolve(process.cwd(), "public/images/hero-bale-bali.jpg");
    const base64 = fs.readFileSync(imgPath).toString("base64");

    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: 'Return JSON {"items":[{"label","xPercent","yPercent"}]} for up to 3 visible furniture pieces in this room.',
              },
              {
                type: "image_url",
                image_url: `data:image/jpeg;base64,${base64}`,
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      return { name: "Mistral Vision", status: "FAIL", detail: `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}` };
    }
    const data = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string | Array<{ type?: string; text?: string }> };
      }>;
    };
    const rawContent = data.choices?.[0]?.message?.content;
    const text =
      typeof rawContent === "string"
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .filter((p) => p?.type === "text" && typeof p.text === "string")
              .map((p) => p.text)
              .join("\n")
          : "";
    const preview = text.slice(0, 220);
    return { name: `Mistral Vision (${model})`, status: preview ? "PASS" : "FAIL", detail: preview };
  } catch (err) {
    return { name: "Mistral Vision", status: "FAIL", detail: String(err) };
  }
}

async function checkFirecrawl() {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return { name: "Firecrawl", status: "SKIP", detail: "FIRECRAWL_API_KEY not set in .env.local" };

  try {
    const res = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: "site:ikea.com rattan pendant lamp",
        limit: 2,
      }),
    });
    if (!res.ok) {
      return { name: "Firecrawl v2", status: "FAIL", detail: `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}` };
    }
    const json = (await res.json()) as { data?: { web?: Array<{ url?: string }> } | Array<{ url?: string }> };
    const list = Array.isArray(json.data) ? json.data : (json.data?.web ?? []);
    const firstUrl = list[0]?.url ?? "none";
    return {
      name: "Firecrawl v2",
      status: list.length > 0 ? "PASS" : "WARN",
      detail: `Found ${list.length} results (top: ${firstUrl})`,
    };
  } catch (err) {
    return { name: "Firecrawl v2", status: "FAIL", detail: String(err) };
  }
}

async function checkAnchorBrowser() {
  const key = process.env.ANCHORBROWSER_API_KEY;
  if (!key) return { name: "Anchor Browser", status: "SKIP", detail: "ANCHORBROWSER_API_KEY not set in .env.local" };

  try {
    const res = await fetch("https://api.anchorbrowser.io/v1/sessions", {
      method: "GET",
      headers: { "anchor-api-key": key },
    });
    return {
      name: "Anchor Browser",
      status: res.ok ? "PASS" : "WARN",
      detail: `HTTP ${res.status} (${res.statusText})`,
    };
  } catch (err) {
    return { name: "Anchor Browser", status: "FAIL", detail: String(err) };
  }
}

async function main() {
  const dotenv = await import("dotenv");
  dotenv.config({ path: ".env.local", override: true });

  console.log("\n=== BARONG Proof-First Smoke Test ===\n");
  const results = await Promise.all([
    checkMistralVision(),
    checkFirecrawl(),
    checkAnchorBrowser(),
  ]);

  for (const r of results) {
    console.log(`[${r.status}] ${r.name}: ${r.detail}`);
  }
  console.log("\nDone.\n");
}

main();

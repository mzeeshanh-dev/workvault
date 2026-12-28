/**
 * Local stand-in for Groq and Cloudinary used ONLY by the Playwright end-to-end suite.
 * The app is pointed at it via GROQ_API_BASE_URL and CLOUDINARY_API_BASE_URL.
 *
 * - Groq: /openai/v1/models and /openai/v1/chat/completions with realistic rate-limit headers.
 *   Keys starting with "gsk_invalid" are rejected with 401.
 * - Cloudinary: signed upload (the request signature is verified with the shared test secret),
 *   resource lookup, destroy and private download.
 *
 * Served over HTTPS with a throwaway self-signed certificate because the Cloudinary SDK only
 * speaks https. The E2E app server and browser are configured to accept it; nothing else is.
 */
import https from "node:https";
import selfsigned from "selfsigned";
import crypto from "node:crypto";

const PORT = Number(process.env.MOCK_PORT || 3199);
const SECRET = process.env.CLOUDINARY_API_SECRET || "e2e_cloudinary_secret";
const assets = new Map(); // public_id -> { bytes, data, format, version, resourceType }
let chatCount = 0;

const sign = (params) =>
  crypto
    .createHash("sha1")
    .update(
      Object.keys(params)
        .sort()
        .map((k) => `${k}=${params[k]}`)
        .join("&") + SECRET
    )
    .digest("hex");

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

const rateHeaders = () => ({
  "x-ratelimit-limit-requests": "1000",
  "x-ratelimit-remaining-requests": String(Math.max(0, 999 - chatCount)),
  "x-ratelimit-reset-requests": "2m59.56s",
  "x-ratelimit-limit-tokens": "6000",
  "x-ratelimit-remaining-tokens": "5800",
  "x-ratelimit-reset-tokens": "7.66s",
});

function groq(req, res, url, body) {
  const key = String(req.headers.authorization || "").replace("Bearer ", "");
  if (key.startsWith("gsk_invalid")) return send(res, 401, { error: { message: "Invalid API Key", code: "invalid_api_key" } });

  if (url.pathname.endsWith("/models")) {
    return send(res, 200, { data: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "whisper-large-v3"].map((id) => ({ id, active: true })) });
  }

  const payload = JSON.parse(body.toString() || "{}");
  chatCount++;
  const messages = payload.messages || [];
  const system = messages[0]?.content || "";
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const passage = lastUser.split('"""')[1]?.trim() ?? "";
  let content = null;
  let toolCalls;

  if (payload.max_completion_tokens === 1) content = "OK";
  else if (payload.tools) {
    // Records assistant with tool calling: search first, then answer citing what the tools returned.
    const toolResults = messages.filter((m) => m.role === "tool").map((m) => JSON.parse(m.content || "{}"));
    if (toolResults.length === 0 && payload.tool_choice !== "none") {
      const question = lastUser.split("Question: ").pop();
      const query = (question.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !["what", "about", "when", "which", "with", "work", "worked"].includes(w)).slice(0, 4).join(" ");
      toolCalls = [
        { id: "call_1", type: "function", function: { name: "search_project_activity", arguments: JSON.stringify({ query }) } },
        { id: "call_2", type: "function", function: { name: "search_project_knowledge", arguments: JSON.stringify({ query: query || "project" }) } },
      ];
    } else {
      const refs = toolResults.flatMap((r) => [...(r.results || []), ...(r.knowledge || []), ...(r.passages || [])]).map((x) => `${x.ref}|${x.workDate || x.file || ""}`);
      content = refs.length
        ? refs.map((r) => { const [ref, label] = r.split("|"); return `- Recorded: ${label} [${ref}]`; }).join("\n")
        : "Your records do not contain information about this.";
    }
  } else if (system.includes("record keeper inside WorkVault")) {
    content = JSON.stringify({
      summary: `Worked on: ${passage.slice(0, 120)}`,
      description: passage,
      workItems: [{ text: passage.slice(0, 80), status: "implemented" }],
      accomplishments: [passage.slice(0, 80)],
      technologies: ["Node.js"],
      keywords: passage.toLowerCase().match(/[a-z]{5,}/g)?.slice(0, 5) || [],
    });
  } else if (system.includes("You extract knowledge")) {
    const first = /\[C1\] \([^)]*\)\n([^\n.]+)/.exec(lastUser)?.[1]?.trim() || "Document content";
    content = JSON.stringify({ items: [{ type: "implemented", statement: `${first}.`, chunk: "C1", excerpt: first, verification: "documented_claim", confidence: 0.9, topics: ["e2e"] }] });
  } else if (system.includes("documentation specialist"))
    content = JSON.stringify({
      sections: [
        { heading: "Project Overview", level: 2, layout: "paragraph", paragraphs: ["WorkVault documents engineering projects."] },
        { heading: "Team Members", level: 2, layout: "table", table: { columns: ["Name", "Role"], rows: [["Ali", "Backend"]] } },
      ],
    });
  else content = JSON.stringify({ result: `Improved the authentication workflow and validated logout. ${passage.length} characters reviewed; pending edge cases remain.` });
  return send(
    res,
    200,
    {
      id: `chatcmpl-${chatCount}`,
      model: payload.model,
      choices: [{ index: 0, finish_reason: toolCalls ? "tool_calls" : "stop", message: { role: "assistant", content, ...(toolCalls ? { tool_calls: toolCalls } : {}) } }],
      usage: { prompt_tokens: 120, completion_tokens: 24, total_tokens: 144 },
    },
    rateHeaders()
  );
}

async function cloudinary(req, res, url, body) {
  const parts = url.pathname.split("/").filter(Boolean); // v1_1, cloud, ...
  const rest = parts.slice(2);

  // POST /v1_1/:cloud/:resourceType/upload  (multipart, from the browser)
  if (req.method === "POST" && rest[1] === "upload") {
    const form = await new Request("http://local/", { method: "POST", headers: { "content-type": req.headers["content-type"] }, body }).formData();
    const params = {};
    let file;
    for (const [k, v] of form.entries()) {
      if (k === "file") file = v;
      else if (!["api_key", "signature", "resource_type"].includes(k)) params[k] = String(v);
    }
    if (sign(params) !== form.get("signature")) return send(res, 401, { error: { message: "Invalid Signature" } });
    if (!file) return send(res, 400, { error: { message: "Missing file" } });
    const data = Buffer.from(await file.arrayBuffer());
    const version = String(Math.floor(Date.now() / 1000));
    const publicId = params.public_id;
    assets.set(publicId, { bytes: data.length, data, format: publicId.split(".").pop(), version, resourceType: rest[0] });
    return send(res, 200, { public_id: publicId, version: Number(version), bytes: data.length, signature: sign({ public_id: publicId, version }), type: "authenticated" });
  }

  // GET /v1_1/:cloud/resources/:rt/authenticated/<public_id...>
  if (req.method === "GET" && rest[0] === "resources") {
    const publicId = decodeURIComponent(rest.slice(3).join("/"));
    const asset = assets.get(publicId);
    if (!asset) return send(res, 404, { error: { message: "Resource not found" } });
    return send(res, 200, { public_id: publicId, bytes: asset.bytes, format: asset.format, version: Number(asset.version), type: "authenticated" });
  }

  // POST /v1_1/:cloud/:rt/destroy
  if (req.method === "POST" && rest[1] === "destroy") {
    const text = body.toString();
    const publicId = text.startsWith("{") ? JSON.parse(text).public_id : new URLSearchParams(text).get("public_id");
    return send(res, 200, { result: assets.delete(publicId) ? "ok" : "not found" });
  }

  // GET /v1_1/:cloud/:rt/download?public_id=...&signature=...&expires_at=...
  if (req.method === "GET" && rest[1] === "download") {
    const publicId = url.searchParams.get("public_id");
    const expires = Number(url.searchParams.get("expires_at"));
    if (!url.searchParams.get("signature") || !expires || expires * 1000 < Date.now()) return send(res, 401, { error: { message: "Expired or unsigned" } });
    const asset = assets.get(publicId);
    if (!asset) return send(res, 404, { error: { message: "Not found" } });
    res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${publicId.split("/").pop()}"` });
    return res.end(asset.data);
  }

  return send(res, 404, { error: { message: `Unhandled ${req.method} ${url.pathname}` } });
}

const pems = selfsigned.generate([{ name: "commonName", value: "localhost" }], { days: 1, keySize: 2048, algorithm: "sha256" });

https
  .createServer({ key: pems.private, cert: pems.cert }, async (req, res) => {
    const url = new URL(req.url, `https://localhost:${PORT}`);
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST", "access-control-allow-headers": "*" });
      return res.end();
    }
    if (url.pathname === "/health") return send(res, 200, { ok: true });
    const body = await readBody(req);
    try {
      if (url.pathname.startsWith("/openai/")) return groq(req, res, url, body);
      if (url.pathname.startsWith("/v1_1/")) return await cloudinary(req, res, url, body);
      send(res, 404, { error: { message: "not found" } });
    } catch (err) {
      send(res, 500, { error: { message: String(err) } });
    }
  })
  .listen(PORT, () => console.log(`mock services on :${PORT}`));

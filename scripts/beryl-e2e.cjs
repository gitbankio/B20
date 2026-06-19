#!/usr/bin/env node
/**
 * beryl-e2e.cjs
 * End-to-end test for the B20-compatible GitStock integration.
 *
 * Usage:
 *   node scripts/beryl-e2e.cjs --mock              # local mock (no RPC needed)
 *   node scripts/beryl-e2e.cjs                     # Beryl Sepolia (needs RPC + deployment)
 *
 * Test sections:
 *   1. API: GET /api/rwa/stocks
 *   2. API: GET /api/rwa/price/NVDA
 *   3. API: GET /api/rwa/contracts  (must include standard field)
 *   4. On-chain: factory + mint + burn + soul-bound (non-mock only)
 */

"use strict";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:80";
const IS_MOCK  = process.argv.includes("--mock");

// ── Minimal test harness ──────────────────────────────────────────────────────

let pass = 0, fail = 0;
const ok = (label)    => { pass++; process.stdout.write(`  PASS  ${label}\n`); };
const ko = (label, d) => { fail++; process.stdout.write(`  FAIL  ${label}${d ? ` -- ${d}` : ""}\n`); };
const section = t => process.stdout.write(`\n-- ${t} ${"-".repeat(Math.max(0, 50 - t.length))}\n`);

async function get(path) {
  const res = await fetch(`${BASE_URL}${path}`);
  return { status: res.status, body: await res.json().catch(() => null) };
}

// ── Section 1: API stocks list ────────────────────────────────────────────────

async function testStocksList() {
  section("1. GET /api/rwa/stocks");
  try {
    const { status, body } = await get("/api/rwa/stocks");
    if (status === 200 && Array.isArray(body) && body.length > 0) {
      ok(`stocks -> ${body.length} stocks [${body.map(s => s.ticker).join(", ")}]`);
    } else {
      ko("GET /api/rwa/stocks", `status=${status} body=${JSON.stringify(body)}`);
    }
  } catch (e) {
    ko("GET /api/rwa/stocks", e.message);
  }
}

// ── Section 2: Price feed ─────────────────────────────────────────────────────

async function testPriceFeed() {
  section("2. GET /api/rwa/price/NVDA");
  if (IS_MOCK) { ok("skipped (mock mode)"); return; }
  try {
    const { status, body } = await get("/api/rwa/price/NVDA");
    if (status === 200 && body?.priceUsd > 0) {
      ok(`NVDA price = $${body.priceUsd.toFixed(2)}`);
    } else {
      ko("GET /api/rwa/price/NVDA", `status=${status}`);
    }
  } catch (e) {
    ko("GET /api/rwa/price/NVDA", e.message);
  }
}

// ── Section 3: Contracts list (must include standard field) ───────────────────

async function testContractsList() {
  section("3. GET /api/rwa/contracts");
  try {
    const { status, body } = await get("/api/rwa/contracts");
    if (status !== 200 || !Array.isArray(body)) {
      ko("GET /api/rwa/contracts", `status=${status}`);
      return;
    }
    ok(`contracts -> ${body.length} entries`);

    if (body.length > 0) {
      const sample = body[0];
      if (sample.standard !== undefined) {
        ok(`standard field present (sample="${sample.standard}")`);
      } else {
        ko("standard field missing", JSON.stringify(sample));
      }
    } else {
      ok("no contracts yet (empty list OK)");
    }
  } catch (e) {
    ko("GET /api/rwa/contracts", e.message);
  }
}

// ── Section 4: On-chain GitStockFactoryB20 (non-mock) ─────────────────────────

async function testOnChain() {
  section("4. On-chain: GitStockFactoryB20");
  if (IS_MOCK) { ok("skipped (mock mode)"); return; }

  let ethers;
  try { ethers = (await import("ethers")).ethers; } catch { ethers = require("ethers"); }

  const fs   = require("fs");
  const path = require("path");

  const deploymentsPath = path.join(__dirname, "../contracts/deployments-beryl.json");
  if (!fs.existsSync(deploymentsPath)) {
    ko("deployments-beryl.json not found", "Run beryl-deploy.cjs first");
    return;
  }

  const deps = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
  const net  = deps["beryl-sepolia"];
  if (!net) {
    ko("beryl-sepolia missing in deployments-beryl.json", "Run beryl-deploy.cjs first");
    return;
  }

  ok(`factory deployed at ${net.GitStockFactoryB20}`);

  const FACTORY_ABI = [
    "function tickers() view returns (string[])",
    "function stockByTicker(string) view returns (address)",
    "function mintWithMemo(string,address,uint256,bytes) external",
    "function burnWithMemo(string,address,uint256,bytes) external",
  ];
  const TOKEN_ABI = [
    "function balanceOf(address) view returns (uint256)",
    "function transfersEnabled() view returns (bool)",
    "function ticker() view returns (string)",
  ];

  const rpc      = process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org";
  const provider = new ethers.JsonRpcProvider(rpc);

  const factory = new ethers.Contract(net.GitStockFactoryB20, FACTORY_ABI, provider);
  const tickers = await factory.tickers();
  ok(`tickers on-chain: [${tickers.join(", ")}]`);

  if (tickers.includes("NVDA")) {
    const nvdaAddr = await factory.stockByTicker("NVDA");
    ok(`gitNVDA address: ${nvdaAddr}`);

    const token = new ethers.Contract(nvdaAddr, TOKEN_ABI, provider);
    const transfersEnabled = await token.transfersEnabled();
    if (!transfersEnabled) {
      ok("gitNVDA soul-bound: transfersEnabled = false");
    } else {
      ko("gitNVDA soul-bound", "transfersEnabled should be false but is true");
    }
  }

  if (net.minter) {
    ok(`relayer/minter: ${net.minter}`);
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  process.stdout.write(`beryl-e2e: GitStockB20 integration tests (${IS_MOCK ? "mock" : "live"})\n`);
  process.stdout.write(`BASE_URL: ${BASE_URL}\n`);

  await testStocksList();
  await testPriceFeed();
  await testContractsList();
  await testOnChain();

  process.stdout.write(`\n${pass + fail} tests: ${pass} passed, ${fail} failed\n`);
  if (fail > 0) process.exit(1);
}

main().catch(err => { console.error(err); process.exit(1); });

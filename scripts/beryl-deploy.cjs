#!/usr/bin/env node
/**
 * beryl-deploy.cjs
 * Deploy GitStockFactoryB20 + per-ticker tokens to Beryl Sepolia or Base Mainnet.
 *
 * Usage:
 *   node scripts/beryl-deploy.cjs              # Beryl Sepolia (default)
 *   node scripts/beryl-deploy.cjs --mainnet    # Base Mainnet
 *
 * Requires env:
 *   DEPLOYER_PRIVATE_KEY  — 0x-prefixed deployer key
 *   RELAYER_SIGNING_KEY   — 0x-prefixed relayer key (used to derive minter address)
 *   BASE_SEPOLIA_RPC_URL  — Base Sepolia RPC (default: https://sepolia.base.org)
 *   BASE_MAINNET_RPC_URL  — Base Mainnet RPC (default: https://mainnet.base.org)
 *
 * Output:
 *   contracts/deployments-beryl.json
 */

"use strict";

const { ethers } = require("ethers");
const fs          = require("fs");
const path        = require("path");

// ── Config ────────────────────────────────────────────────────────────────────

const IS_MAINNET = process.argv.includes("--mainnet");
const RPC_URL    = IS_MAINNET
  ? (process.env.BASE_MAINNET_RPC_URL ?? "https://mainnet.base.org")
  : (process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const CHAIN_ID   = IS_MAINNET ? 8453 : 84532;
const NETWORK    = IS_MAINNET ? "beryl-mainnet" : "beryl-sepolia";

const STOCKS = [
  { ticker: "NVDA", name: "Gitbank NVIDIA",       symbol: "gitNVDA", decimals: 9 },
  { ticker: "TSLA", name: "Gitbank Tesla",         symbol: "gitTSLA", decimals: 9 },
  { ticker: "AAPL", name: "Gitbank Apple",         symbol: "gitAAPL", decimals: 9 },
  { ticker: "MSFT", name: "Gitbank Microsoft",     symbol: "gitMSFT", decimals: 9 },
  { ticker: "COIN", name: "Gitbank Coinbase",      symbol: "gitCOIN", decimals: 9 },
  { ticker: "SPCX", name: "Gitbank SpaceX",        symbol: "gitSPCX", decimals: 9 },
  { ticker: "META", name: "Gitbank Meta",          symbol: "gitMETA", decimals: 9 },
  { ticker: "GOOGL", name: "Gitbank Google",       symbol: "gitGOOGL", decimals: 9 },
];

// ── Load compiled artifact ────────────────────────────────────────────────────

const ARTIFACTS_DIR = path.join(__dirname, "../contracts/artifacts-hardhat/src/b20");
const FACTORY_ABI   = JSON.parse(
  fs.readFileSync(
    path.join(ARTIFACTS_DIR, "GitStockFactoryB20.sol/GitStockFactoryB20.json"),
    "utf8",
  ),
).abi;
const FACTORY_BYTECODE = JSON.parse(
  fs.readFileSync(
    path.join(ARTIFACTS_DIR, "GitStockFactoryB20.sol/GitStockFactoryB20.json"),
    "utf8",
  ),
).bytecode;

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network  = await provider.getNetwork();

  if (Number(network.chainId) !== CHAIN_ID) {
    throw new Error(`Wrong chain: expected ${CHAIN_ID}, got ${network.chainId}`);
  }

  const deployerPk = process.env.DEPLOYER_PRIVATE_KEY;
  const relayerPk  = process.env.RELAYER_SIGNING_KEY;
  if (!deployerPk || !relayerPk) {
    throw new Error("Missing DEPLOYER_PRIVATE_KEY or RELAYER_SIGNING_KEY");
  }

  const deployer      = new ethers.Wallet(deployerPk, provider);
  const minterAddress = new ethers.Wallet(relayerPk).address;

  console.log(`\nDeploying to ${NETWORK} (chainId ${CHAIN_ID})`);
  console.log(`Deployer : ${deployer.address}`);
  console.log(`Minter   : ${minterAddress}`);
  const bal = await provider.getBalance(deployer.address);
  console.log(`Balance  : ${ethers.formatEther(bal)} ETH`);
  if (bal === 0n) throw new Error("Deployer has no ETH. Fund it first.");

  // ── Deploy GitStockFactoryB20 ────────────────────────────────────────────

  console.log("\n[1/2] Deploying GitStockFactoryB20...");
  const Factory   = new ethers.ContractFactory(FACTORY_ABI, FACTORY_BYTECODE, deployer);
  const factory   = await Factory.deploy(minterAddress, deployer.address);
  await factory.waitForDeployment();
  const factoryAddress = await factory.getAddress();
  const deployTx  = factory.deploymentTransaction();
  console.log(`  GitStockFactoryB20 : ${factoryAddress}`);
  console.log(`  Deploy tx          : ${deployTx?.hash}`);

  // ── Deploy per-ticker tokens ─────────────────────────────────────────────

  console.log("\n[2/2] Deploying stock tokens...");
  const stocks = {};

  for (const s of STOCKS) {
    process.stdout.write(`  ${s.symbol} (${s.ticker})... `);
    const tx       = await factory.deployStock(s.name, s.symbol, s.ticker, s.decimals, { gasLimit: 2_000_000 });
    const receipt  = await tx.wait();
    const tokenAddr = await factory.stockByTicker(s.ticker);
    stocks[s.ticker] = { address: tokenAddr, txHash: receipt.hash };
    console.log(`${tokenAddr}`);
  }

  // ── Verify tickers list ──────────────────────────────────────────────────

  const tickers = await factory.tickers();
  console.log(`\nTickers registered: [${tickers.join(", ")}]`);

  // ── Save deployments-beryl.json ──────────────────────────────────────────

  const deploymentsPath = path.join(__dirname, "../contracts/deployments-beryl.json");
  const existing        = fs.existsSync(deploymentsPath)
    ? JSON.parse(fs.readFileSync(deploymentsPath, "utf8"))
    : {};

  existing[NETWORK] = {
    chainId:            CHAIN_ID,
    deployedAt:         new Date().toISOString(),
    version:            "2.0.0",
    standard:           "b20-compatible",
    GitStockFactoryB20: factoryAddress,
    deployer:           deployer.address,
    minter:             minterAddress,
    stocks,
  };

  fs.writeFileSync(deploymentsPath, JSON.stringify(existing, null, 2));
  console.log(`\nSaved to contracts/deployments-beryl.json`);

  const scanBase = IS_MAINNET ? "https://basescan.org" : "https://sepolia.basescan.org";
  console.log(`\nBasescan: ${scanBase}/address/${factoryAddress}#code`);
  console.log("\nDone.");
}

main().catch(err => { console.error(err); process.exit(1); });

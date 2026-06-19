import { expect }   from "chai";
import { ethers }   from "hardhat";
import { AbiCoder } from "ethers";

/**
 * GitStockB20 — tests for B20-compatible soul-bound RWA token (Base Beryl)
 *
 * Covers:
 *   1. Factory deploys gitNVDA
 *   2. mintWithMemo — correct balance + event with encoded GitHub memo
 *   3. burnWithMemo — zeroes balance + event
 *   4. Soul-bound: transfer() reverts
 *   5. Soul-bound: approve() reverts
 *   6. Access control: non-minter cannot mint
 *   7. Access control: non-admin cannot set transfer policy
 *   8. burnBlocked — admin can seize a blocked account
 *   9. Pause — minter cannot mint while paused
 *  10. Deploy same ticker twice reverts
 *  11. Tickers list reflects deployed stocks
 *  12. Multiple stocks: gitAAPL independent of gitNVDA
 */
describe("GitStockFactoryB20", function () {
  const coder = AbiCoder.defaultAbiCoder();

  function makeMemo(githubUserId: string, issueId: number, ticker: string, usdcSpent: number) {
    return coder.encode(
      ["string", "uint256", "string", "uint256"],
      [githubUserId, issueId, ticker, usdcSpent],
    );
  }

  let factory: Awaited<ReturnType<typeof ethers.deployContract>>;
  let minter:  Awaited<ReturnType<typeof ethers.getSigner>>;
  let admin:   Awaited<ReturnType<typeof ethers.getSigner>>;
  let user:    Awaited<ReturnType<typeof ethers.getSigner>>;
  let other:   Awaited<ReturnType<typeof ethers.getSigner>>;

  const NVDA = { name: "Gitbank NVIDIA", symbol: "gitNVDA", ticker: "NVDA", dec: 9 };
  const AAPL = { name: "Gitbank Apple",  symbol: "gitAAPL", ticker: "AAPL", dec: 9 };

  const AMOUNT = 1_000_000_000n; // 1.0 (9 decimals)

  beforeEach(async function () {
    [admin, minter, user, other] = await ethers.getSigners();
    factory = await ethers.deployContract("GitStockFactoryB20", [minter.address, admin.address]);
    await factory.waitForDeployment();
  });

  // 1. Deploy
  it("deploys gitNVDA and records address", async function () {
    const tx = await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec);
    await tx.wait();
    const addr = await factory.stockByTicker(NVDA.ticker);
    expect(addr).to.not.equal(ethers.ZeroAddress);
  });

  // 2. mintWithMemo
  it("mintWithMemo: correct balance + MintWithMemo event", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    const tokenAddr = await factory.stockByTicker(NVDA.ticker);
    const token = await ethers.getContractAt("GitStockTokenB20", tokenAddr);

    const memo = makeMemo("12345", 42, "NVDA", 100_000_000);

    await expect(factory.connect(minter).mintWithMemo(NVDA.ticker, user.address, AMOUNT, memo))
      .to.emit(token, "MintWithMemo")
      .withArgs(user.address, AMOUNT, memo);

    expect(await token.balanceOf(user.address)).to.equal(AMOUNT);
  });

  // 3. burnWithMemo
  it("burnWithMemo: zeroes balance + BurnWithMemo event", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    const tokenAddr = await factory.stockByTicker(NVDA.ticker);
    const token = await ethers.getContractAt("GitStockTokenB20", tokenAddr);

    await (await factory.connect(minter).mintWithMemo(NVDA.ticker, user.address, AMOUNT, "0x")).wait();

    const burnMemo = makeMemo("12345", 43, "NVDA", 100_000_000);
    await expect(factory.connect(minter).burnWithMemo(NVDA.ticker, user.address, AMOUNT, burnMemo))
      .to.emit(token, "BurnWithMemo")
      .withArgs(user.address, AMOUNT, burnMemo);

    expect(await token.balanceOf(user.address)).to.equal(0n);
  });

  // 4. Soul-bound: transfer
  it("transfer() reverts — soul-bound by policy", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    await (await factory.connect(minter).mintWithMemo(NVDA.ticker, user.address, AMOUNT, "0x")).wait();

    const token = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(NVDA.ticker));
    await expect(token.connect(user).transfer(other.address, 1n))
      .to.be.revertedWith("gitStockB20: soul-bound, transfers disabled by policy");
  });

  // 5. Soul-bound: approve
  it("approve() reverts — approvals disabled", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    const token = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(NVDA.ticker));
    await expect(token.connect(user).approve(other.address, 1n))
      .to.be.revertedWith("gitStockB20: soul-bound, approvals disabled");
  });

  // 6. Access control: non-minter
  it("non-minter cannot mint", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    await expect(factory.connect(user).mintWithMemo(NVDA.ticker, user.address, AMOUNT, "0x"))
      .to.be.revertedWith("GitStockFactoryB20: only minter");
  });

  // 7. Access control: non-admin cannot set transfer policy
  it("non-admin cannot set transfer policy", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    const token = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(NVDA.ticker));
    await expect(token.connect(user).setTransferPolicy(true))
      .to.be.reverted;
  });

  // 8. burnBlocked
  it("burnBlocked: admin seizes full balance", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    await (await factory.connect(minter).mintWithMemo(NVDA.ticker, user.address, AMOUNT * 5n, "0x")).wait();

    const token = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(NVDA.ticker));
    await expect(token.connect(admin).burnBlocked(user.address))
      .to.emit(token, "BlockedAssetBurned")
      .withArgs(user.address, AMOUNT * 5n);

    expect(await token.balanceOf(user.address)).to.equal(0n);
  });

  // 9. Pause
  it("minter cannot mint when paused", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    const token = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(NVDA.ticker));

    await token.connect(admin).pause();
    await expect(factory.connect(minter).mintWithMemo(NVDA.ticker, user.address, AMOUNT, "0x"))
      .to.be.revertedWithCustomError(token, "EnforcedPause");
  });

  // 10. Duplicate ticker
  it("deploying same ticker twice reverts", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    await expect(factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec))
      .to.be.revertedWith("GitStockFactoryB20: already deployed");
  });

  // 11. Tickers list
  it("tickers() returns all deployed tickers", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    await (await factory.connect(admin).deployStock(AAPL.name, AAPL.symbol, AAPL.ticker, AAPL.dec)).wait();
    const tickers = await factory.tickers();
    expect(tickers).to.deep.equal(["NVDA", "AAPL"]);
  });

  // 12. Multiple stocks are independent
  it("multiple stocks: balances are independent", async function () {
    await (await factory.connect(admin).deployStock(NVDA.name, NVDA.symbol, NVDA.ticker, NVDA.dec)).wait();
    await (await factory.connect(admin).deployStock(AAPL.name, AAPL.symbol, AAPL.ticker, AAPL.dec)).wait();
    await (await factory.connect(minter).mintWithMemo(NVDA.ticker, user.address, AMOUNT, "0x")).wait();

    const nvdaToken = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(NVDA.ticker));
    const aaplToken = await ethers.getContractAt("GitStockTokenB20", await factory.stockByTicker(AAPL.ticker));

    expect(await nvdaToken.balanceOf(user.address)).to.equal(AMOUNT);
    expect(await aaplToken.balanceOf(user.address)).to.equal(0n);
  });
});

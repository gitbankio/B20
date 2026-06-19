// SPDX-License-Identifier: Apache-2.0
// https://gitbank.io
pragma solidity 0.8.34;

import "./GitStockTokenB20.sol";

/**
 * @title GitStockFactoryB20
 * @notice Deploys and manages B20-compatible GitStockToken contracts per ticker.
 *         One token per stock ticker (gitNVDA, gitAAPL, ...) shared across all users.
 *         VERSION "2.0.0" — Base Beryl upgrade.
 *
 *         B20 UPGRADE PATH:
 *         This factory currently deploys Solidity contracts that fully implement
 *         the B20 Asset variant interface (IB20Asset). When Base publishes the
 *         official B20 precompile deployer address, deployStock() will be updated
 *         to call IB20Deployer(B20_DEPLOYER).deployAsset(config) instead.
 *         All external callers (relayer, webhook) require zero changes on upgrade.
 *
 *         Memo encoding for mint/burn:
 *         abi.encode(githubUserId string, issueId uint256, ticker string, usdcSpent uint256)
 */
contract GitStockFactoryB20 {
    string public constant VERSION = "2.0.0";

    address public immutable minter;   // Gitbank relayerSigner EOA — can mint/burn
    address public immutable admin;    // Gitbank deployer EOA — can register new stocks

    mapping(string => address) public stockByTicker;
    string[] private _tickers;

    event GitStockB20Deployed(
        string  indexed ticker,
        address indexed token,
        string  name,
        string  symbol,
        uint8   decimals
    );

    modifier onlyAdmin() {
        require(msg.sender == admin, "GitStockFactoryB20: only admin");
        _;
    }

    modifier onlyMinter() {
        require(msg.sender == minter, "GitStockFactoryB20: only minter");
        _;
    }

    constructor(address minter_, address admin_) {
        require(minter_ != address(0), "GitStockFactoryB20: zero minter");
        require(admin_  != address(0), "GitStockFactoryB20: zero admin");
        minter = minter_;
        admin  = admin_;
    }

    /**
     * @notice Deploy a new B20-compatible GitStockToken for a ticker.
     *         Decimals 9 matches Ondo Token-2022 SPL on Solana.
     */
    function deployStock(
        string memory name_,
        string memory symbol_,
        string memory ticker_,
        uint8  decimals_
    ) external onlyAdmin returns (address tokenAddress) {
        require(bytes(ticker_).length > 0,                   "GitStockFactoryB20: empty ticker");
        require(stockByTicker[ticker_] == address(0),        "GitStockFactoryB20: already deployed");

        // Token's MINTER_ROLE and BURNER_ROLE granted to THIS factory contract —
        // the factory proxies all mint/burn calls and enforces its own onlyMinter
        // check against the EOA relayer. This avoids cross-contract role juggling.
        GitStockTokenB20 token = new GitStockTokenB20(
            name_, symbol_, ticker_, decimals_,
            address(this), // MINTER_ROLE = factory (factory checks EOA onlyMinter)
            address(this), // BURNER_ROLE = factory (factory checks EOA onlyMinter)
            admin,         // PAUSER_ROLE
            admin          // DEFAULT_ADMIN_ROLE
        );

        tokenAddress = address(token);
        stockByTicker[ticker_] = tokenAddress;
        _tickers.push(ticker_);

        emit GitStockB20Deployed(ticker_, tokenAddress, name_, symbol_, decimals_);
    }

    /**
     * @notice Mint gitStock tokens with on-chain GitHub memo.
     *         memo = abi.encode(githubUserId, issueId, ticker, usdcSpent)
     */
    function mintWithMemo(
        string   calldata ticker_,
        address  to,
        uint256  amount,
        bytes    calldata memo
    ) external onlyMinter {
        address token = stockByTicker[ticker_];
        require(token != address(0), "GitStockFactoryB20: unknown ticker");
        GitStockTokenB20(token).mintWithMemo(to, amount, memo);
    }

    /**
     * @notice Burn gitStock tokens with on-chain GitHub memo.
     *         memo = abi.encode(githubUserId, issueId, ticker, usdcSpent)
     */
    function burnWithMemo(
        string   calldata ticker_,
        address  from,
        uint256  amount,
        bytes    calldata memo
    ) external onlyMinter {
        address token = stockByTicker[ticker_];
        require(token != address(0), "GitStockFactoryB20: unknown ticker");
        GitStockTokenB20(token).burnWithMemo(from, amount, memo);
    }

    /**
     * @notice Direct mint without memo — for backwards compatibility.
     */
    function mint(string calldata ticker_, address to, uint256 amount) external onlyMinter {
        address token = stockByTicker[ticker_];
        require(token != address(0), "GitStockFactoryB20: unknown ticker");
        GitStockTokenB20(token).mint(to, amount);
    }

    /**
     * @notice Direct burn without memo — for backwards compatibility.
     */
    function burn(string calldata ticker_, address from, uint256 amount) external onlyMinter {
        address token = stockByTicker[ticker_];
        require(token != address(0), "GitStockFactoryB20: unknown ticker");
        GitStockTokenB20(token).burn(from, amount);
    }

    function tickers() external view returns (string[] memory) { return _tickers; }

    function getStock(string calldata ticker_) external view returns (address) {
        return stockByTicker[ticker_];
    }
}

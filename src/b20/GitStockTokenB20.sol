// SPDX-License-Identifier: Apache-2.0
// https://gitbank.io
pragma solidity 0.8.34;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title GitStockTokenB20
 * @notice B20-compatible soul-bound ERC-20 for gitStock RWA tokens (Base Beryl).
 *         Satisfies the IB20Asset interface (see IB20Asset.sol) without inheriting
 *         it directly to avoid Solidity diamond-override conflicts with ERC20.
 *
 *         Key properties vs the original GitStockToken (ERC-20):
 *         - Role-based access control: MINTER_ROLE, BURNER_ROLE, PAUSER_ROLE
 *         - Soul-bound via transfer policy (not hard revert) — mirrors B20 API
 *         - mintWithMemo / burnWithMemo: on-chain GitHub audit trail
 *         - burnBlocked: freeze-and-seize for RWA compliance
 *         - Pausable: emergency stop
 *         - Decimals 9 (matches Ondo Token-2022 SPL on Solana)
 *
 *         B20 UPGRADE PATH:
 *         When Base publishes the B20 precompile deployer address, this contract
 *         is replaced by a native B20 deployed via the precompile. The interface
 *         (mintWithMemo, burnWithMemo, transfer policy) is identical to B20 spec,
 *         so the relayer and webhook code require zero changes on upgrade.
 *
 *         VERSION: 2.0.0 (Beryl)
 */
contract GitStockTokenB20 is ERC20, AccessControl, Pausable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant BURNER_ROLE = keccak256("BURNER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint8  private immutable _dec;
    string public  ticker;           // e.g. "NVDA"
    bool   public  transfersEnabled; // false = soul-bound (B20 transfer policy)

    // ── Events (mirrors B20 transfer memo spec) ───────────────────────────────
    event MintWithMemo(address indexed to,   uint256 amount, bytes memo);
    event BurnWithMemo(address indexed from, uint256 amount, bytes memo);
    event TransferPolicyChanged(bool transfersEnabled);
    event BlockedAssetBurned(address indexed account, uint256 amount);

    constructor(
        string memory name_,
        string memory symbol_,
        string memory ticker_,
        uint8  decimals_,
        address minter_,
        address burner_,
        address pauser_,
        address admin_
    ) ERC20(name_, symbol_) {
        require(minter_ != address(0), "GitStockTokenB20: zero minter");
        require(admin_  != address(0), "GitStockTokenB20: zero admin");
        _dec    = decimals_;
        ticker  = ticker_;
        transfersEnabled = false; // soul-bound by default

        _grantRole(DEFAULT_ADMIN_ROLE, admin_);
        _grantRole(MINTER_ROLE,        minter_);
        _grantRole(BURNER_ROLE,        burner_ != address(0) ? burner_ : minter_);
        _grantRole(PAUSER_ROLE,        pauser_ != address(0) ? pauser_ : admin_);
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    // ── Mint / Burn ───────────────────────────────────────────────────────────

    function mint(address to, uint256 amount)
        external onlyRole(MINTER_ROLE) whenNotPaused
    {
        _mint(to, amount);
    }

    function burn(address from, uint256 amount)
        external onlyRole(BURNER_ROLE) whenNotPaused
    {
        _burn(from, amount);
    }

    function mintWithMemo(address to, uint256 amount, bytes calldata memo)
        external onlyRole(MINTER_ROLE) whenNotPaused
    {
        _mint(to, amount);
        emit MintWithMemo(to, amount, memo);
    }

    function burnWithMemo(address from, uint256 amount, bytes calldata memo)
        external onlyRole(BURNER_ROLE) whenNotPaused
    {
        _burn(from, amount);
        emit BurnWithMemo(from, amount, memo);
    }

    function transferWithMemo(address, uint256, bytes calldata) external pure returns (bool) {
        revert("gitStockB20: soul-bound, transfers disabled by policy");
    }

    // ── Transfer Policy ───────────────────────────────────────────────────────

    function setTransferPolicy(bool _enabled) external onlyRole(DEFAULT_ADMIN_ROLE) {
        transfersEnabled = _enabled;
        emit TransferPolicyChanged(_enabled);
    }

    // ── Burn Blocked Assets ───────────────────────────────────────────────────

    function burnBlocked(address account) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 amount = balanceOf(account);
        require(amount > 0, "GitStockTokenB20: zero balance");
        _burn(account, amount);
        emit BlockedAssetBurned(account, amount);
    }

    // ── Pause ─────────────────────────────────────────────────────────────────

    function pause()   external onlyRole(PAUSER_ROLE) { _pause(); }
    function unpause() external onlyRole(PAUSER_ROLE) { _unpause(); }

    // ── Soul-bound: P2P transfers blocked by policy ───────────────────────────

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            require(transfersEnabled, "gitStockB20: soul-bound, transfers disabled by policy");
        }
        super._update(from, to, value);
    }

    function transfer(address, uint256) public pure override returns (bool) {
        revert("gitStockB20: soul-bound, transfers disabled by policy");
    }

    function transferFrom(address, address, uint256) public pure override returns (bool) {
        revert("gitStockB20: soul-bound, transfers disabled by policy");
    }

    function approve(address, uint256) public pure override returns (bool) {
        revert("gitStockB20: soul-bound, approvals disabled");
    }
}

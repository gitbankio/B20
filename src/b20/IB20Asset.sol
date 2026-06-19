// SPDX-License-Identifier: Apache-2.0
// https://gitbank.io
pragma solidity 0.8.34;

/**
 * @title IB20Asset
 * @notice Interface for Base B20 Asset variant tokens (Base Beryl network upgrade).
 *         B20 is Base's native token standard — logic runs as a precompile in the
 *         node software (Rust), not as EVM bytecode. ERC-20 compatible.
 *
 *         This interface captures the B20 Asset variant spec:
 *         - ERC-20 full parity
 *         - Role-based access control (MINTER_ROLE, BURNER_ROLE, PAUSER_ROLE)
 *         - Transfer policies (soul-bound by policy, not by revert)
 *         - Mint/burn with on-chain memos (payment IDs, GitHub metadata)
 *         - Burn blocked assets (freeze-and-seize for RWA compliance)
 *         - Pausable
 *
 *         Source: https://base.org/blog/beryl-testnet
 */
interface IB20Asset {
    // ── ERC-20 ────────────────────────────────────────────────────────────────
    function name()                                          external view returns (string memory);
    function symbol()                                        external view returns (string memory);
    function decimals()                                      external view returns (uint8);
    function totalSupply()                                   external view returns (uint256);
    function balanceOf(address account)                      external view returns (uint256);
    function transfer(address to, uint256 amount)            external returns (bool);
    function transferFrom(address from, address to, uint256) external returns (bool);
    function approve(address spender, uint256 amount)        external returns (bool);
    function allowance(address owner, address spender)       external view returns (uint256);

    // ── Mint / Burn ───────────────────────────────────────────────────────────
    function mint(address to, uint256 amount)                external;
    function burn(address from, uint256 amount)              external;

    // ── Mint / Burn with memo ─────────────────────────────────────────────────
    // memo: ABI-encoded { githubUserId, issueId, ticker, usdcSpent }
    function mintWithMemo(address to, uint256 amount, bytes calldata memo)   external;
    function burnWithMemo(address from, uint256 amount, bytes calldata memo) external;

    // ── Transfer with memo ────────────────────────────────────────────────────
    function transferWithMemo(address to, uint256 amount, bytes calldata memo) external returns (bool);

    // ── Transfer Policy ───────────────────────────────────────────────────────
    // false = soul-bound (no P2P transfers). Default.
    function setTransferPolicy(bool transfersEnabled) external;
    function transfersEnabled()                       external view returns (bool);

    // ── Burn Blocked Assets (RWA compliance: freeze-and-seize) ───────────────
    function burnBlocked(address account) external;

    // ── Roles ─────────────────────────────────────────────────────────────────
    function MINTER_ROLE() external view returns (bytes32);
    function BURNER_ROLE() external view returns (bytes32);
    function PAUSER_ROLE() external view returns (bytes32);

    function grantRole(bytes32 role, address account)  external;
    function revokeRole(bytes32 role, address account) external;
    function hasRole(bytes32 role, address account)    external view returns (bool);

    // ── Pause ─────────────────────────────────────────────────────────────────
    function pause()              external;
    function unpause()            external;
    function paused()             external view returns (bool);
}

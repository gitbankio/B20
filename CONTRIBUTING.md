# Contributing to gitbankio/B20

Thanks for your interest in contributing to gitbank/B20.

## What is this repo

B20-compatible soul-bound gitStock contracts for Base Beryl.
Implements the Base B20 Asset variant interface for RWA stock tokens.

## Before you start

- Open an issue first for non-trivial changes
- For security issues, do not open a public issue

## Development setup

```bash
pnpm install
npx hardhat compile
npx hardhat test test/GitStockB20.ts
```

## Conventions

- Solidity 0.8.34, optimizer enabled, evmVersion cancun
- All public functions must have NatSpec comments
- TypeScript strict mode, no `any`
- Memo encoding: `abi.encode(string, uint256, string, uint256)` — do not change layout

## Testing

All 12 tests must pass before opening a PR:

```bash
npx hardhat test test/GitStockB20.ts
```

## Pull requests

- One concern per PR
- Clear description of what changed and why
- Reference related issues with `Closes #<number>`

## License

By contributing, you agree that your contributions will be licensed under the Apache License 2.0.

# PirexEth Ops CLI

A CLI tool for PirexEth operations (harvest, dissolve-validator, etc.) using CubeSigner for transaction signing.

## Available Commands

- **harvest** - Harvest ETH rewards from the RewardRecipient contract

## Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```

2. Create a `.env` file from the example:
   ```bash
   cp .env.example .env
   ```

3. Configure your `.env` file:
   - `RPC_URL`: Your Ethereum RPC endpoint (Alchemy, Infura, etc.)
   - `NETWORK`: `mainnet` or `holesky`
   - `PIREX_ETH_ADDRESS`: The PirexEth contract address
   - `HARVEST_KEEPER_ADDRESS`: The address of the CubeSigner key used for harvesting
   - `CUBIST_SESSION_FILE`: Path to the CubeSigner session JSON file (default: `signer-session.json`)

4. Place your CubeSigner session file (e.g., `signer-session.json`) in the project root.

## Usage

### Harvest

Run the harvest command (simulates first, then prompts to broadcast):
```bash
pnpm run harvest
```

Or simulate only:
```bash
pnpm run harvest:simulate
```

Or broadcast directly (skip confirmation):
```bash
pnpm run harvest:broadcast
```

## Harvest Command

### What it does

1. Loads the CubeSigner session and refreshes it
2. Connects to the specified network using the RPC URL
3. Fetches the RewardRecipient address from PirexEth contract
4. Gets the entire ETH balance of the RewardRecipient
5. Signs the transaction using CubeSigner
6. Calls `harvest(amount, endBlock)` with:
   - `amount`: The entire ETH balance
   - `endBlock`: The current finalized block number
7. Waits for transaction confirmation and reports success/failure
8. **Prints the state values you need to manually update in AWS Secrets Manager**

## Manual State Update

After a successful harvest, the script will print the JSON state you need to update in AWS Secrets Manager (HARVEST_KEEPER_STATE_SECRET_ID). This includes:
- `lastHarvestCheckpointBlock`: The finalized block used for harvest
- `lastRewards`: Reset to "0"
- `lastBlockRewards`: Reset to "0"
- `lastMevRewards`: Reset to "0"

It will also print the refreshed CubeSigner session if you need to update it in Secrets Manager.

## Security Notes

- Never commit your `.env` file with real credentials
- Never commit your `signer-session.json` file
- The CubeSigner key should only have permissions to call the `harvest` function

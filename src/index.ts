import 'dotenv/config';
import * as cs from '@cubist-labs/cubesigner-sdk';
import * as readline from 'readline';
import {
  createPublicClient,
  http,
  getContract,
  formatEther,
  encodeFunctionData,
  toHex,
  Chain,
} from 'viem';
import { mainnet, holesky } from 'viem/chains';
import { pirexEthAbi, rewardRecipientAbi } from './abis';

const {
  RPC_URL,
  NETWORK,
  PIREX_ETH_ADDRESS,
  HARVEST_KEEPER_ADDRESS,
  CUBIST_SESSION_FILE,
  END_BLOCK,
} = process.env;

// Get mode from command line argument
const mode = process.argv[2] || 'simulate';
const isSimulation = mode !== 'broadcast';

async function main() {
  console.log(`🌾 Starting Harvest Script (CubeSigner) - Mode: ${isSimulation ? 'SIMULATE' : 'BROADCAST'}...\n`);

  if (isSimulation) {
    console.log('⚠️  SIMULATION MODE - No transaction will be broadcast');
    console.log('    Run with "broadcast" argument to execute the transaction\n');
  }

  // Validate environment variables
  if (!RPC_URL) {
    throw new Error('RPC_URL is required');
  }
  if (!PIREX_ETH_ADDRESS) {
    throw new Error('PIREX_ETH_ADDRESS is required');
  }
  if (!HARVEST_KEEPER_ADDRESS) {
    throw new Error('HARVEST_KEEPER_ADDRESS is required');
  }
  if (!END_BLOCK) {
    console.log('⚠️  END_BLOCK is not set in environment variables.');
    console.log('   Please set END_BLOCK to the block number you want to use for harvest.');
    console.log('   Exiting gracefully.\n');
    return;
  }

  const endBlock = BigInt(END_BLOCK);
  const sessionFile = CUBIST_SESSION_FILE || 'signer-session.json';

  // Determine network/chain
  let chain: Chain;
  switch (NETWORK) {
    case 'mainnet':
      chain = mainnet;
      break;
    case 'holesky':
      chain = holesky;
      break;
    default:
      console.log('NETWORK not specified, defaulting to mainnet');
      chain = mainnet;
  }

  console.log(`📡 Network: ${chain.name}`);
  console.log(`📍 PirexEth Address: ${PIREX_ETH_ADDRESS}`);
  console.log(`🔑 Harvest Keeper Address: ${HARVEST_KEEPER_ADDRESS}`);
  console.log(`📁 CubeSigner Session File: ${sessionFile}\n`);

  // Load CubeSigner session
  console.log('🔐 Loading CubeSigner session...');
  const signer = await cs.CubeSigner.loadSignerSession(
    new cs.JsonFileSessionStorage(sessionFile)
  );

  // Force refresh session before performing action
  await signer.sessionMgr.refresh();
  const newSession = await signer.sessionMgr.storage.retrieve();
  console.log('✅ CubeSigner session loaded and refreshed\n');

  // Create public client
  const transport = http(RPC_URL);
  const publicClient = createPublicClient({
    chain,
    transport,
  });

  const keeperSignerAccount = HARVEST_KEEPER_ADDRESS as `0x${string}`;
  const secpKeyStr = keeperSignerAccount;

  // Get PirexEth contract
  const pirexEthContract = getContract({
    abi: pirexEthAbi,
    address: PIREX_ETH_ADDRESS as `0x${string}`,
    client: publicClient,
  });

  // Get reward recipient address
  const rewardRecipientAddress = (await pirexEthContract.read.rewardRecipient()) as `0x${string}`;
  console.log(`📬 Reward Recipient Address: ${rewardRecipientAddress}`);

  // Get the ETH balance of the reward recipient at the specified end block
  const totalRewards = await publicClient.getBalance({
    address: rewardRecipientAddress,
    blockNumber: endBlock,
  });

  console.log(`📦 End Block: ${endBlock}`);
  console.log(`💰 Reward Recipient Balance at block ${endBlock}: ${formatEther(totalRewards)} ETH`);

  if (totalRewards === 0n) {
    console.log('\n⚠️  No rewards to harvest. Balance is 0.');
    return;
  }

  try {
    // Get current gas prices
    const { maxFeePerGas, maxPriorityFeePerGas } = await publicClient.estimateFeesPerGas();
    console.log(`\n⛽ Max Fee Per Gas: ${formatEther(maxFeePerGas || 0n)} ETH`);
    console.log(`⛽ Max Priority Fee: ${formatEther(maxPriorityFeePerGas || 0n)} ETH`);

    // Prepare transaction data
    const txData = encodeFunctionData({
      abi: rewardRecipientAbi,
      functionName: 'harvest',
      args: [totalRewards, endBlock],
    });

    // Estimate gas
    const gasEstimate = await publicClient.estimateGas({
      account: keeperSignerAccount,
      to: rewardRecipientAddress,
      data: txData,
    });
    console.log(`⛽ Gas Estimate: ${gasEstimate}`);

    // Estimate transaction cost
    const estimatedCost = gasEstimate * (maxFeePerGas || 0n);
    console.log(`💸 Estimated Max Tx Cost: ${formatEther(estimatedCost)} ETH`);

    // Get nonce
    const nonce = await publicClient.getTransactionCount({
      address: keeperSignerAccount,
    });
    console.log(`🔢 Nonce: ${nonce}`);

    // Build EVM sign request for CubeSigner
    const txObj: cs.EvmSignRequest = {
      chain_id: chain.id,
      tx: {
        to: rewardRecipientAddress,
        type: '0x02',
        gas: toHex(gasEstimate),
        data: txData,
        maxFeePerGas: toHex(maxFeePerGas as bigint),
        maxPriorityFeePerGas: toHex(maxPriorityFeePerGas as bigint),
        nonce: toHex(nonce),
      } as any,
    };

    // Print simulation summary
    console.log('\n' + '='.repeat(80));
    console.log('📋 TRANSACTION SUMMARY');
    console.log('='.repeat(80));
    console.log(`  To: ${rewardRecipientAddress}`);
    console.log(`  Function: harvest(uint256 _amount, uint256 _endBlock)`);
    console.log(`  Args:`);
    console.log(`    - _amount: ${totalRewards.toString()} (${formatEther(totalRewards)} ETH)`);
    console.log(`    - _endBlock: ${endBlock}`);
    console.log(`  Gas Limit: ${gasEstimate}`);
    console.log(`  Max Fee Per Gas: ${maxFeePerGas} wei`);
    console.log(`  Max Priority Fee: ${maxPriorityFeePerGas} wei`);
    console.log(`  Nonce: ${nonce}`);
    console.log(`  Chain ID: ${chain.id}`);
    console.log('='.repeat(80));

    if (isSimulation) {
      console.log('\n✅ SIMULATION SUCCESSFUL');
      console.log('   Transaction can be executed.\n');
      
      // Ask for confirmation to broadcast
      const confirmed = await askConfirmation('\n🔔 Do you want to broadcast this transaction now? (yes/no): ');
      
      if (!confirmed) {
        console.log('\n❌ Broadcast cancelled by user.');
        console.log('   You can run "pnpm run harvest:broadcast" later to execute.\n');
        return;
      }
      
      console.log('\n✅ Confirmed! Proceeding to broadcast...\n');
    }

    // BROADCAST MODE - Actually send the transaction
    console.log(`🚀 Broadcasting harvest of ${formatEther(totalRewards)} ETH...\n`);
    console.log('📝 Signing transaction with CubeSigner...');

    // Sign with CubeSigner
    const sig = await signer.signEvm(secpKeyStr, txObj);
    const signedTx = sig.data().rlp_signed_tx as `0x${string}`;

    console.log('✅ Transaction signed');
    console.log('📤 Broadcasting transaction...');

    // Send raw transaction
    const hash = await publicClient.sendRawTransaction({
      serializedTransaction: signedTx,
    });

    console.log(`📝 Transaction Hash: ${hash}`);
    console.log('⏳ Waiting for confirmation...\n');

    // Wait for transaction receipt
    const receipt = await publicClient.waitForTransactionReceipt({ hash });

    if (receipt.status === 'success') {
      console.log('✅ Harvest successful!');
      console.log(`📋 Block Number: ${receipt.blockNumber}`);
      console.log(`⛽ Gas Used: ${receipt.gasUsed}`);
      console.log(`🔗 Transaction: ${getExplorerUrl(chain, hash)}`);

      // Print state update information for manual update
      console.log('\n' + '='.repeat(80));
      console.log('📋 MANUAL STATE UPDATE REQUIRED');
      console.log('='.repeat(80));
      console.log('\nUpdate the following values in AWS Secrets Manager (HARVEST_KEEPER_STATE_SECRET_ID):');
      console.log('\n```json');
      console.log(JSON.stringify({
        lastHarvestCheckpointBlock: endBlock.toString(),
        lastRewards: '0',
        lastBlockRewards: '0',
        lastMevRewards: '0',
      }, null, 2));
      console.log('```');
      console.log('\nField explanations:');
      console.log(`  - lastHarvestCheckpointBlock: ${endBlock.toString()} (the finalized block used for harvest)`);
      console.log('  - lastRewards: "0" (reset to 0 after successful harvest)');
      console.log('  - lastBlockRewards: "0" (reset to 0 after successful harvest)');
      console.log('  - lastMevRewards: "0" (reset to 0 after successful harvest)');
      console.log('='.repeat(80));

      // Also print the refreshed session info
      console.log('\n📋 CUBIST SESSION UPDATE (if using AWS Secrets Manager):');
      console.log('='.repeat(80));
      console.log('The CubeSigner session has been refreshed. If you are storing the session in');
      console.log('AWS Secrets Manager, update CUBIST_HARVEST_KEEPER_SESSION_SECRET_ID with:');
      console.log('\n```json');
      console.log(JSON.stringify(newSession, null, 2));
      console.log('```');
      console.log('='.repeat(80));
    } else {
      console.log('❌ Transaction failed!');
      console.log(receipt);
    }
  } catch (error: any) {
    console.error('❌ Error during harvest:', error.message || error);
    if (error.cause) {
      console.error('Cause:', error.cause);
    }
    throw error;
  }
}

function getExplorerUrl(chain: Chain, txHash: string): string {
  const explorerUrl = chain.blockExplorers?.default?.url || 'https://etherscan.io';
  return `${explorerUrl}/tx/${txHash}`;
}

function askConfirmation(prompt: string): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      const normalized = answer.toLowerCase().trim();
      resolve(normalized === 'yes' || normalized === 'y');
    });
  });
}

// Run the script
main()
  .then(() => {
    console.log('\n🏁 Script completed.');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Fatal error:', error);
    process.exit(1);
  });

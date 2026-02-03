import 'dotenv/config';
import * as fs from 'fs';
import * as readline from 'readline';
import { Pier2Client, ValidatorExitMessageResponse } from './pier2-client';

const {
  PIER2_API_KEY,
  PIER2_BASE_URL,
  VALIDATOR_PUBKEYS_FILE,
} = process.env;

// Get mode from command line argument
const mode = process.argv[2] || 'help';

async function main() {
  console.log('🔓 Validator Unstake (Exit) Script\n');

  // Validate environment
  if (!PIER2_API_KEY) {
    console.error('❌ PIER2_API_KEY is required');
    console.error('   Set it in your .env file');
    process.exit(1);
  }

  const client = new Pier2Client({
    apiKey: PIER2_API_KEY,
    baseUrl: PIER2_BASE_URL,
  });

  // Get validator pubkeys
  const pubkeys = getValidatorPubkeys();

  if (pubkeys.length === 0 && mode !== 'queue') {
    console.error('❌ No validator pubkeys provided');
    console.error('   Set VALIDATOR_PUBKEYS_FILE in .env or pass pubkeys as arguments');
    console.error('   Example: pnpm run unstake:generate 0x1234... 0x5678...');
    process.exit(1);
  }

  console.log('='.repeat(60));
  console.log('Pier Two Validator Exit');
  console.log('='.repeat(60));
  
  if (mode !== 'queue') {
    console.log(`\nTotal validators to exit: ${pubkeys.length}\n`);
  }

  switch (mode) {
    case 'generate':
      await generateExitMessages(client, pubkeys);
      break;
    case 'bulk':
      await bulkWithdraw(client, pubkeys);
      break;
    case 'queue':
      await showQueueStats(client);
      break;
    default:
      showHelp();
  }
}

function getValidatorPubkeys(): string[] {
  // First check command line args (after mode)
  const argsKeys = process.argv.slice(3).filter(arg => arg.startsWith('0x'));
  if (argsKeys.length > 0) {
    return argsKeys;
  }

  // Then check file
  const pubkeysFile = VALIDATOR_PUBKEYS_FILE || 'validator-pubkeys.txt';
  if (fs.existsSync(pubkeysFile)) {
    const content = fs.readFileSync(pubkeysFile, 'utf-8');
    return content
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.startsWith('0x'));
  }

  return [];
}

async function generateExitMessages(client: Pier2Client, pubkeys: string[]) {
  console.log('📝 Generating pre-signed exit messages...\n');

  try {
    const exitMessages = await client.genPresignedExitMsg(pubkeys);
    
    if (exitMessages.length === 0) {
      console.log('⚠️  No exit messages generated.');
      console.log('   This can happen if validators are not active or not known to Pier Two.');
      return;
    }

    console.log(`✅ Generated ${exitMessages.length} exit messages:\n`);
    
    exitMessages.forEach((msg, index) => {
      console.log(`${index + 1}. Pubkey: ${msg.pubkey.substring(0, 20)}...${msg.pubkey.substring(msg.pubkey.length - 10)}`);
      console.log(`   Validator Index: ${msg.exitMessage.message.validator_index}`);
      console.log(`   Epoch: ${msg.exitMessage.message.epoch}`);
      console.log('');
    });

    // Save exit messages to file
    const outputPath = './exit-messages.json';
    fs.writeFileSync(outputPath, JSON.stringify(exitMessages, null, 2));
    console.log(`💾 Exit messages saved to ${outputPath}`);

    // Prompt for confirmation before broadcasting
    console.log('\n' + '='.repeat(60));
    console.log('📋 REVIEW the exit messages above before broadcasting.');
    console.log('='.repeat(60));
    
    const confirmed = await askConfirmation('\n🔔 Do you want to broadcast these exit messages now? (yes/no): ');
    
    if (!confirmed) {
      console.log('\n❌ Broadcast cancelled.');
      console.log('   To broadcast later, run: pnpm run unstake:bulk');
      return;
    }

    console.log('\n✅ Confirmed! Broadcasting exit messages...\n');
    await broadcastExitMessages(client, exitMessages);

  } catch (error: any) {
    console.error('❌ Failed to generate exit messages:', error.message || error);
  }
}

async function broadcastExitMessages(client: Pier2Client, exitMessages: ValidatorExitMessageResponse[]) {
  let successCount = 0;
  let errorCount = 0;

  for (const msg of exitMessages) {
    try {
      await client.broadcastPresignedExitMsg(msg.exitMessage);
      console.log(`✅ Broadcast successful for validator ${msg.exitMessage.message.validator_index}`);
      successCount++;
    } catch (error: any) {
      console.error(`❌ Failed to broadcast for ${msg.pubkey.substring(0, 20)}...: ${error.message}`);
      errorCount++;
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log('📊 BROADCAST SUMMARY');
  console.log('='.repeat(60));
  console.log(`  Total: ${exitMessages.length}`);
  console.log(`  Success: ${successCount}`);
  console.log(`  Errors: ${errorCount}`);
  console.log('='.repeat(60));
}

async function bulkWithdraw(client: Pier2Client, pubkeys: string[]) {
  console.log('🚀 Performing bulk withdraw (generate + broadcast)...\n');
  console.log('⚠️  WARNING: This will initiate validator exits immediately!\n');

  // List validators
  console.log('Validators to exit:');
  pubkeys.forEach((pk, i) => {
    console.log(`  ${i + 1}. ${pk.substring(0, 20)}...${pk.substring(pk.length - 10)}`);
  });

  const confirmed = await askConfirmation('\n🔔 Are you sure you want to exit these validators? (yes/no): ');
  
  if (!confirmed) {
    console.log('\n❌ Bulk withdraw cancelled.');
    return;
  }

  console.log('\n✅ Confirmed! Initiating bulk withdraw...\n');

  try {
    const errors = await client.bulkWithdrawValidators(pubkeys);
    
    if (errors.length === 0) {
      console.log('✅ All validators successfully submitted for exit!');
    } else {
      console.log(`⚠️  Exit completed with ${errors.length} errors:\n`);
      errors.forEach((err, index) => {
        console.log(`${index + 1}. Pubkey: ${err.pubkey.substring(0, 30)}...`);
        console.log(`   Error: ${err.message}`);
        console.log('');
      });
    }

    const successCount = pubkeys.length - errors.length;
    console.log('\n' + '='.repeat(60));
    console.log('📊 BULK WITHDRAW SUMMARY');
    console.log('='.repeat(60));
    console.log(`  Total: ${pubkeys.length}`);
    console.log(`  Success: ${successCount}`);
    console.log(`  Errors: ${errors.length}`);
    console.log('='.repeat(60));

  } catch (error: any) {
    console.error('❌ Failed to perform bulk withdraw:', error.message || error);
  }
}

async function showQueueStats(client: Pier2Client) {
  console.log('📊 Fetching validator queue stats...\n');

  try {
    const stats = await client.getValidatorQueueStats();
    
    console.log('Current Validator Queue Status:');
    console.log('-'.repeat(40));
    console.log(`Entry Wait Time: ${stats.entryWaitingTime || 'N/A'}`);
    console.log(`Exit Wait Time: ${stats.exitWaitingTime || 'N/A'}`);
    console.log(`Active Validators: ${stats.activeValidators?.toLocaleString() || 'N/A'}`);
    console.log(`Exiting Validators: ${stats.exitingValidators?.toLocaleString() || 'N/A'}`);
    console.log(`Entering Validators: ${stats.enteringValidators?.toLocaleString() || 'N/A'}`);
    if (stats.avgApr7d) console.log(`Average APR (7d): ${stats.avgApr7d}%`);
    if (stats.avgApr31d) console.log(`Average APR (31d): ${stats.avgApr31d}%`);

  } catch (error: any) {
    console.error('❌ Failed to get queue stats:', error.message || error);
  }
}

function showHelp() {
  console.log('Usage: pnpm run unstake:<mode> [pubkeys...]\n');
  console.log('Modes:');
  console.log('  generate  - Generate pre-signed exit messages, then prompt to broadcast');
  console.log('  bulk      - Generate and broadcast exit messages in one request');
  console.log('  queue     - Show current validator queue stats\n');
  console.log('Examples:');
  console.log('  pnpm run unstake:generate');
  console.log('  pnpm run unstake:generate 0x1234... 0x5678...');
  console.log('  pnpm run unstake:bulk');
  console.log('  pnpm run unstake:queue\n');
  console.log('Validator pubkeys can be provided:');
  console.log('  1. As command line arguments');
  console.log('  2. In a file specified by VALIDATOR_PUBKEYS_FILE env var');
  console.log('  3. In validator-pubkeys.txt (default)');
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

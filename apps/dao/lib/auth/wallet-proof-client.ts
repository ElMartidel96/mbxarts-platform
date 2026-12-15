/**
 * Browser-side creation of wallet proofs (see wallet-proof-message.ts).
 */

import type { Account } from 'thirdweb/wallets';
import { buildWalletProofMessage, type WalletProof, type WalletProofAction } from './wallet-proof-message';

export async function createWalletProof(
  account: Account,
  action: WalletProofAction,
  payload: unknown
): Promise<WalletProof> {
  const message = buildWalletProofMessage({
    wallet: account.address,
    action,
    payload,
    issuedAt: new Date().toISOString(),
  });
  const signature = await account.signMessage({ message });
  return { message, signature };
}

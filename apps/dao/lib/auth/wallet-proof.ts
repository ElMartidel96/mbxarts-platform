/**
 * Server-side verification of wallet proofs (see wallet-proof-message.ts).
 *
 * Verifies that the request was signed by the wallet that owns the profile, for this exact
 * action and payload, within the last few minutes. Supports EOAs and smart accounts
 * (ERC-1271 / ERC-6492) through thirdweb's verifySignature.
 */

import { verifyEOASignature, verifySignature } from 'thirdweb/auth';
import { base } from 'thirdweb/chains';
import { getClient } from '@/lib/thirdweb/client';
import {
  hashWalletProofPayload,
  parseWalletProofMessage,
  WALLET_PROOF_MAX_AGE_MS,
  WALLET_PROOF_MAX_CLOCK_SKEW_MS,
  type WalletProofAction,
} from './wallet-proof-message';

export type WalletProofResult = { ok: true } | { ok: false; error: string };

/**
 * Header that server-to-server clients (e.g. Proyecto Patria) use to send the proof as
 * base64url(JSON), so older API versions that read the body strictly keep working.
 */
export const WALLET_PROOF_HEADER = 'x-wallet-proof';
const MAX_PROOF_HEADER_LENGTH = 8192;

/** Decodes the proof from the x-wallet-proof header, or returns undefined. */
export function proofFromHeaders(headers: Headers): unknown {
  const raw = headers.get(WALLET_PROOF_HEADER);
  if (!raw || raw.length > MAX_PROOF_HEADER_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    return undefined;
  }
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}

export async function verifyWalletProof(options: {
  wallet: string;
  action: WalletProofAction;
  payload: unknown;
  proof: unknown;
  now?: Date;
}): Promise<WalletProofResult> {
  const { wallet, action, payload, proof } = options;
  const now = (options.now ?? new Date()).getTime();
  if (
    typeof proof !== 'object' ||
    proof === null ||
    typeof (proof as { message?: unknown }).message !== 'string' ||
    typeof (proof as { signature?: unknown }).signature !== 'string'
  ) {
    return { ok: false, error: 'Wallet signature required' };
  }
  const { message, signature } = proof as { message: string; signature: string };
  if (!/^0x[0-9a-fA-F]+$/.test(signature) || signature.length > 20000) {
    return { ok: false, error: 'Invalid wallet signature' };
  }
  const fields = parseWalletProofMessage(message);
  if (!fields) return { ok: false, error: 'Invalid wallet signature' };
  if (fields.wallet !== wallet.toLowerCase() || fields.action !== action) {
    return { ok: false, error: 'Wallet signature does not match this request' };
  }
  if (fields.payloadHash !== hashWalletProofPayload(payload)) {
    return { ok: false, error: 'Wallet signature does not match this request' };
  }
  const issuedAt = Date.parse(fields.issuedAt);
  if (issuedAt > now + WALLET_PROOF_MAX_CLOCK_SKEW_MS || now - issuedAt > WALLET_PROOF_MAX_AGE_MS) {
    return { ok: false, error: 'Wallet signature expired. Please sign again.' };
  }

  let valid = false;
  try {
    const client = getClient();
    valid = client
      ? await verifySignature({ message, signature, address: wallet, client, chain: base })
      : await verifyEOASignature({ message, signature, address: wallet });
  } catch {
    valid = false;
  }
  return valid ? { ok: true } : { ok: false, error: 'Invalid wallet signature' };
}

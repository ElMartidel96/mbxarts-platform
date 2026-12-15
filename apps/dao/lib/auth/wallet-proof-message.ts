/**
 * Wallet proof message (isomorphic: browser and server).
 *
 * Sensitive profile actions (editing a profile, setting recovery credentials) must be signed by
 * the wallet that owns the profile. The signed message binds the wallet, the action, a hash of
 * the exact payload and a timestamp, so a signature cannot be reused for another wallet, another
 * action or different data, and it expires after WALLET_PROOF_MAX_AGE_MS.
 */

import { keccak256, stringToBytes } from 'thirdweb/utils';

export const WALLET_PROOF_VERSION = 1;
export const WALLET_PROOF_MAX_AGE_MS = 5 * 60 * 1000;
export const WALLET_PROOF_MAX_CLOCK_SKEW_MS = 60 * 1000;

export type WalletProofAction = 'profile:update' | 'profile:recovery';
const ACTIONS: readonly WalletProofAction[] = ['profile:update', 'profile:recovery'];

export interface WalletProof {
  message: string;
  signature: string;
}

export interface WalletProofFields {
  wallet: string;
  action: WalletProofAction;
  payloadHash: string;
  issuedAt: string;
  version: number;
}

/** JSON with object keys sorted recursively, so the same payload always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function hashWalletProofPayload(payload: unknown): string {
  return keccak256(stringToBytes(canonicalJson(payload)));
}

export function buildWalletProofMessage(options: {
  wallet: string;
  action: WalletProofAction;
  payload: unknown;
  issuedAt: string;
}): string {
  return [
    'MBXarts account action',
    '',
    'Only sign this if you are changing your own profile.',
    '',
    `Wallet: ${options.wallet.toLowerCase()}`,
    `Action: ${options.action}`,
    `Payload: ${hashWalletProofPayload(options.payload)}`,
    `Issued At: ${options.issuedAt}`,
    `Version: ${WALLET_PROOF_VERSION}`,
  ].join('\n');
}

const LINE = /^(Wallet|Action|Payload|Issued At|Version): (.+)$/;

export function parseWalletProofMessage(message: string): WalletProofFields | null {
  if (typeof message !== 'string' || message.length > 2000) return null;
  const fields: Record<string, string> = {};
  for (const line of message.split('\n')) {
    const match = LINE.exec(line);
    if (match) fields[match[1]] = match[2];
  }
  const action = fields['Action'] as WalletProofAction | undefined;
  if (
    !fields['Wallet'] ||
    !/^0x[a-f0-9]{40}$/.test(fields['Wallet']) ||
    !action ||
    !ACTIONS.includes(action) ||
    !/^0x[a-f0-9]{64}$/.test(fields['Payload'] ?? '') ||
    !fields['Issued At'] ||
    Number.isNaN(Date.parse(fields['Issued At'])) ||
    fields['Version'] !== String(WALLET_PROOF_VERSION)
  ) {
    return null;
  }
  return {
    wallet: fields['Wallet'],
    action,
    payloadHash: fields['Payload'],
    issuedAt: fields['Issued At'],
    version: WALLET_PROOF_VERSION,
  };
}

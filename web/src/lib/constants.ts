import { Networks } from '@stellar/stellar-sdk';

/** LivePoll contract, deployed + initialized on Stellar testnet. */
export const CONTRACT_ID = 'CDV32URMYYBF7UPCXOXGZMXLLVE75Z3UBZRMAIKJ3CDTIAIM45BHBMIX';

export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const NETWORK_PASSPHRASE = Networks.TESTNET;

/** Any existing account works as the source for read-only simulations. */
export const READ_SOURCE = 'GCXWOCNYVVOBGV2B5CWGRP2J4HCUW7PFQRJZNNLBIHOMUSK5I3T253C4';

export const explorerTx = (hash: string) =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string) =>
  `https://stellar.expert/explorer/testnet/contract/${id}`;
export const explorerAccount = (addr: string) =>
  `https://stellar.expert/explorer/testnet/account/${addr}`;

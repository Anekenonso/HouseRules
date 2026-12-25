#!/usr/bin/env node
/**
 * Extend TTL for HouseRules testnet contracts (guard, spending
 * limit, rehearsal smart account) instance + code entries.
 * Anyone may pay rent; uses a throwaway friendbot payer, no secrets.
 * Run before expiry — checked 2026-12-19: ~3.2 days remained.
 */
import {rpc,xdr,Address,Keypair,Networks,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
const s=new rpc.Server('https://soroban-testnet.stellar.org');
const payer=Keypair.random();
await fetch('https://friendbot.stellar.org?addr='+payer.publicKey());
const ids=['CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB','CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q','CCK3KUZYDDINYJ62GGIO3PFXWIMGELKUACIB6NTP5XNI2E2KLOMCIPA5'];
const keys=[];
for(const id of ids){
  const k=xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({contract:Address.fromString(id).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),durability:xdr.ContractDataDurability.persistent}));
  keys.push(k);
  const r=await s.getLedgerEntries(k);
  const wasmHash=r.entries[0].val.contractData.val.instance.executable.wasmHash; const wasmHex=wasmHash.toString('hex');
  keys.push(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:wasmHash})));
  console.log(id.slice(0,8),'wasm',wasmHex);
}
const account=await s.getAccount(payer.publicKey());
const data=new xdr.SorobanTransactionData({ext:xdr.SorobanTransactionDataExt.v0(),resources:new xdr.SorobanResources({footprint:new xdr.LedgerFootprint({readOnly:keys,readWrite:[]}),instructions:1000000,diskReadBytes:100000,writeBytes:100000}),resourceFee:4000000n});
let tx=new TransactionBuilder(account,{fee:'5000000',networkPassphrase:Networks.TESTNET})
  .addOperation(Operation.extendFootprintTtl({extendTo:1000000}))
  .setSorobanData(data)
  .setTimeout(120).build();
const sim=await s.simulateTransaction(tx);
console.log('sim error', rpc.Api.isSimulationError(sim)?sim.error:'ok');
if(!rpc.Api.isSimulationError(sim)){
  const assembled=rpc.assembleTransaction(tx,sim).build();
  assembled.sign(payer);
  const sent=await s.sendTransaction(assembled);
  console.log('sent',sent.hash,sent.status);
  for(let i=0;i<30;i++){const g=await s.getTransaction(sent.hash); if(g.status!=='NOT_FOUND'){console.log('final',g.status,'ledger',g.ledger);break;} await new Promise(r=>setTimeout(r,2000));}
}
const latest=await s.getLatestLedger();
for(const id of ids){
  const k=xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({contract:Address.fromString(id).toScAddress(),key:xdr.ScVal.scvLedgerKeyContractInstance(),durability:xdr.ContractDataDurability.persistent}));
  const r=await s.getLedgerEntries(k); const e=r.entries[0];
  console.log(id.slice(0,8),'liveUntil',e.liveUntilLedgerSeq,'remainingDays',((e.liveUntilLedgerSeq-latest.sequence)*5/86400).toFixed(1));
}

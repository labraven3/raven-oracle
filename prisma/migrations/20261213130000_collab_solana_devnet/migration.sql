-- Widen existing mint target format without changing any immutable binding.
ALTER TABLE "CollabMintTarget" DROP CONSTRAINT "CollabMintTarget_check";
ALTER TABLE "CollabMintTarget" ADD CONSTRAINT "CollabMintTarget_chain_address_check"
CHECK (("chain" ~ '^eip155:[1-9][0-9]{0,14}$' AND "address" ~ '^0x[0-9a-f]{40}$') OR ("chain" IN ('solana:mainnet','solana:devnet') AND "address" ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'));

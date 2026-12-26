//! Demo x402 payment contract.
//!
//! A minimal "agent pays merchant" contract used to seed verifiable demo
//! data for the Agent Payments Dashboard. Each `pay_as` call performs a real
//! token transfer on Stellar and emits an x402-style payment event that the
//! indexer decodes. Mainnet-compatible: the indexer detects this event shape
//! (and the USDC-memo x402 convention) on any network.

#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, contracttype, token::Client as TokenClient, Address, Env, String, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub payer: Address,
    pub merchant: Address,
    pub token: Address,
    pub amount: i128,
    pub service: String,
    pub nonce: u64,
}

#[contracttype]
pub enum DataKey {
    Payments(u64),
    Nonce,
}

#[contract]
pub struct DemoX402;

#[contractimpl]
impl DemoX402 {
    /// Agent `payer` pays `merchant` `amount` of `token` for `service`.
    /// Auth: payer. Emits event topics: ["x402_payment", merchant],
    /// data: [payer, token, amount, service, nonce].
    pub fn pay_as(
        env: Env,
        payer: Address,
        merchant: Address,
        token: Address,
        amount: i128,
        service: String,
    ) -> u64 {
        if amount <= 0 {
            panic!("amount must be positive");
        }
        payer.require_auth();
        TokenClient::new(&env, &token).transfer(&payer, &merchant, &amount);

        let nonce: u64 = env.storage().persistent().get(&DataKey::Nonce).unwrap_or(0);
        let new_nonce = nonce + 1;
        env.storage().persistent().set(&DataKey::Nonce, &new_nonce);

        let payment = Payment {
            payer: payer.clone(),
            merchant: merchant.clone(),
            token: token.clone(),
            amount,
            service: service.clone(),
            nonce: new_nonce,
        };
        env.storage().persistent().set(&DataKey::Payments(new_nonce), &payment);

        env.events().publish(
            (String::from_str(&env, "x402_payment"), merchant.clone()),
            (payer, token, amount, service, new_nonce),
        );
        new_nonce
    }

    /// Number of payments recorded.
    pub fn payment_count(env: Env) -> u64 {
        env.storage().persistent().get(&DataKey::Nonce).unwrap_or(0)
    }

    /// Retrieve one payment by nonce.
    pub fn get_payment(env: Env, nonce: u64) -> Option<Payment> {
        env.storage().persistent().get(&DataKey::Payments(nonce))
    }

    /// All payment nonces recorded.
    pub fn payment_ids(env: Env) -> Vec<u64> {
        let n = Self::payment_count(env.clone());
        let mut ids = Vec::new(&env);
        for i in 1..=n {
            ids.push_back(i);
        }
        ids
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::token::StellarAssetClient;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn test_pay_as_records_and_emits() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register_contract(None, DemoX402);
        let token_admin = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let token = token_admin.address();
        let sac = StellarAssetClient::new(&env, &token);
        let payer = Address::generate(&env);
        let merchant = Address::generate(&env);
        sac.mint(&payer, &1_000_000);

        let client = DemoX402Client::new(&env, &id);
        client.pay_as(&payer, &merchant, &token, &500, &String::from_str(&env, "api/gpt-4o"));

        assert_eq!(client.payment_count(), 1);
        let p = client.get_payment(&1).unwrap();
        assert_eq!(p.amount, 500);
        assert_eq!(p.payer, payer);
        assert_eq!(p.merchant, merchant);
    }
}

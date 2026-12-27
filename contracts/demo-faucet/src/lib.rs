//! Hands out worthless demo tokens on testnet, so anyone can run the demo
//! without our keys. It must be the admin of the token it mints.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, panic_with_error, symbol_short, token, Address, Env, Symbol};

const TOKEN: Symbol = symbol_short!("TOKEN");
/// 50,000 tokens with 7 decimals.
const MAX_DRIP: i128 = 500_000_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
}

#[contract]
pub struct DemoFaucet;

#[contractimpl]
impl DemoFaucet {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&TOKEN, &token);
    }

    pub fn drip(env: Env, to: Address, amount: i128) {
        if amount <= 0 || amount > MAX_DRIP {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        let token: Address = env.storage().instance().get(&TOKEN).unwrap();
        token::StellarAssetClient::new(&env, &token).mint(&to, &amount);
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn anyone_can_get_a_limited_amount() {
        let env = Env::default();
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let faucet = env.register(DemoFaucet, (asset.address(),));
        env.mock_all_auths();
        token::StellarAssetClient::new(&env, &asset.address()).set_admin(&faucet);
        env.set_auths(&[]);

        let (client, to) = (DemoFaucetClient::new(&env, &faucet), Address::generate(&env));
        client.drip(&to, &MAX_DRIP);
        assert_eq!(token::TokenClient::new(&env, &asset.address()).balance(&to), MAX_DRIP);
        for amount in [0, -1, MAX_DRIP + 1] {
            assert_eq!(client.try_drip(&to, &amount), Err(Ok(Error::InvalidAmount.into())));
        }
    }
}

//! Deploys Nibble vaults. The code and the platform fee are the same for every
//! vault and cannot be changed after the factory is deployed.
#![no_std]
use interface::Config;
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, xdr::ToXdr, Address, BytesN, ContractExecutable, Env,
};

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub vault_wasm: BytesN<32>,
    pub channel_wasm: BytesN<32>,
    pub platform: Address,
    pub fee_bps: u32,
}

#[contracttype]
enum DataKey {
    Settings,
}

#[contractevent]
pub struct VaultCreated {
    #[topic]
    pub owner: Address,
    pub vault: Address,
}

#[contract]
pub struct VaultFactory;

#[contractimpl]
impl VaultFactory {
    pub fn __constructor(env: Env, settings: Settings) {
        env.storage().instance().set(&DataKey::Settings, &settings);
    }

    /// Deploys a vault owned by `owner`. The address depends on the owner, so
    /// nobody else can take it first by reusing the salt.
    pub fn create_vault(
        env: Env,
        owner: Address,
        salt: BytesN<32>,
        token: Address,
        strategy: Address,
        refund_wait: u32,
    ) -> Address {
        owner.require_auth();
        let settings = Self::get_settings(env.clone());
        let config = Config {
            token,
            strategy,
            channel_wasm: settings.channel_wasm,
            refund_wait,
            platform: settings.platform,
            fee_bps: settings.fee_bps,
        };
        let salt = env.crypto().sha256(&(owner.clone(), salt).to_xdr(&env));
        let vault = env
            .deployer()
            .with_current_contract(BytesN::from(salt))
            .deploy_contract(ContractExecutable::Wasm(settings.vault_wasm), (owner.clone(), config));
        VaultCreated {
            owner,
            vault: vault.clone(),
        }
        .publish(&env);
        vault
    }

    pub fn get_settings(env: Env) -> Settings {
        env.storage().instance().get(&DataKey::Settings).unwrap()
    }
}

#[cfg(test)]
extern crate std;
#[cfg(test)]
mod test;

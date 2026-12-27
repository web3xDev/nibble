use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, MockAuth, MockAuthInvoke},
    IntoVal,
};
use vault::VaultClient;

struct World {
    env: Env,
    settings: Settings,
    factory: Address,
    token: Address,
    strategy: Address,
}

fn world() -> World {
    let env = Env::default();
    let settings = Settings {
        // Built by `npm run build:contracts`, which must run before the tests.
        vault_wasm: env
            .deployer()
            .upload_contract_wasm(include_bytes!("../../../target/wasm32v1-none/release/vault.wasm").as_slice()),
        channel_wasm: BytesN::from_array(&env, &[7; 32]),
        platform: Address::generate(&env),
        fee_bps: 500,
    };
    let factory = env.register(VaultFactory, (settings.clone(),));
    let (token, strategy) = (Address::generate(&env), Address::generate(&env));
    World {
        env,
        settings,
        factory,
        token,
        strategy,
    }
}

impl World {
    fn create(&self, signer: &Address, owner: &Address, salt: u8) -> Result<Address, ()> {
        let salt = BytesN::from_array(&self.env, &[salt; 32]);
        let args = (owner, &salt, &self.token, &self.strategy, 60u32).into_val(&self.env);
        let invoke = MockAuthInvoke {
            contract: &self.factory,
            fn_name: "create_vault",
            args,
            sub_invokes: &[],
        };
        self.env.mock_auths(&[MockAuth {
            address: signer,
            invoke: &invoke,
        }]);
        VaultFactoryClient::new(&self.env, &self.factory)
            .try_create_vault(owner, &salt, &self.token, &self.strategy, &60)
            .map(|vault| vault.unwrap())
            .map_err(|_| ())
    }
}

#[test]
fn a_vault_gets_the_factorys_fixed_terms() {
    let w = world();
    let owner = Address::generate(&w.env);
    let vault = w.create(&owner, &owner, 1).unwrap();
    let events = std::format!("{:?}", w.env.events().all().filter_by_contract(&w.factory));
    assert!(events.contains("vault_created"), "{events}");
    let client = VaultClient::new(&w.env, &vault);
    assert_eq!(client.get_owner(), owner);
    assert_eq!(
        client.get_config(),
        Config {
            token: w.token.clone(),
            strategy: w.strategy.clone(),
            channel_wasm: w.settings.channel_wasm.clone(),
            refund_wait: 60,
            platform: w.settings.platform.clone(),
            fee_bps: 500,
        }
    );
}

#[test]
fn nobody_can_create_a_vault_for_someone_else() {
    let w = world();
    let (owner, attacker) = (Address::generate(&w.env), Address::generate(&w.env));
    assert_eq!(w.create(&attacker, &owner, 1), Err(()));
}

#[test]
fn a_salt_cannot_be_taken_from_another_owner() {
    let w = world();
    let (owner, attacker) = (Address::generate(&w.env), Address::generate(&w.env));
    let first = w.create(&attacker, &attacker, 1).unwrap();
    let second = w.create(&owner, &owner, 1).unwrap();
    assert_ne!(first, second);
    assert_eq!(w.create(&owner, &owner, 1), Err(()));
}

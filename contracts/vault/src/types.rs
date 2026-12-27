use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN, Vec};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidConfig = 2,
    AgentNotFound = 3,
    AgentExists = 4,
    AgentNotActive = 5,
    AgentHasOpenChannels = 6,
    MerchantNotAllowed = 7,
    InsufficientCredit = 8,
    DailyLimitExceeded = 9,
    /// The payment would leave the vault with less than the principal.
    PrincipalProtected = 10,
    ChannelExists = 11,
    ChannelNotFound = 12,
    ChannelClosing = 13,
    ChannelStillOpen = 14,
    WeightOverflow = 15,
    TooMany = 16,
    Unauthorized = 17,
    InsufficientPrincipal = 18,
}

#[contracttype]
pub enum DataKey {
    Config,
    State,
    Agents,
    Channel(Address),
    /// The one open channel for an (agent, merchant) pair.
    OpenChannel(Address, Address),
}

#[contracttype]
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
    pub principal: i128,
    /// Tokens held by the vault itself. Counted here rather than read from the
    /// token, because channel refunds arrive without calling the vault.
    pub cash: i128,
    /// Yield not assigned to any agent. Belongs to the owner.
    pub unallocated: i128,
    pub fee_credit: i128,
    /// All yield ever recognised, before the platform share.
    pub total_yield: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Agent {
    /// ed25519 key that signs off-chain channel payments.
    pub key: BytesN<32>,
    pub weight_bps: u32,
    pub credit: i128,
    /// Most the agent can move into channels per UTC day.
    pub daily_limit: i128,
    pub day: u64,
    pub day_funded: i128,
    pub active: bool,
    pub merchants: Vec<Address>,
    pub open_channels: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Channel {
    pub agent: Address,
    pub merchant: Address,
    pub funded: i128,
    pub closing: bool,
}

#[contractevent]
pub struct Deposited {
    pub amount: i128,
    pub principal: i128,
}

#[contractevent]
pub struct Withdrawn {
    pub amount: i128,
    pub paid: i128,
    pub principal: i128,
}

#[contractevent]
pub struct Accrued {
    pub gross: i128,
    pub fee: i128,
}

#[contractevent]
pub struct AgentUpdated {
    #[topic]
    pub agent: Address,
}

#[contractevent]
pub struct AgentRemoved {
    #[topic]
    pub agent: Address,
}

#[contractevent]
pub struct ChannelOpened {
    #[topic]
    pub agent: Address,
    #[topic]
    pub merchant: Address,
    pub channel: Address,
    pub amount: i128,
}

#[contractevent]
pub struct ChannelToppedUp {
    #[topic]
    pub agent: Address,
    pub channel: Address,
    pub amount: i128,
}

#[contractevent]
pub struct ChannelReconciled {
    #[topic]
    pub agent: Address,
    pub channel: Address,
    pub spent: i128,
    pub returned: i128,
}

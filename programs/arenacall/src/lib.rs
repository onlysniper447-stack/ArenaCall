//! ArenaCall: two agents call UP/DOWN on a Pyth price, users stake USDC on which agent wins.
//!
//! Trust model: the keeper (config.authority) opens rounds and posts calls, nothing else.
//! Start and end prices are read from Pyth PriceUpdateV2 accounts inside the program and must
//! be fully verified and published inside a short window after lock_ts / end_ts. Anyone can lock,
//! settle or trigger a stale refund. The keeper can never move vault funds or choose an outcome.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS"); // replace via `anchor keys sync`

pub const BPS: u128 = 10_000;
pub const PROTOCOL_FEE_BPS: u128 = 300;
pub const CREATOR_FEE_BPS: u128 = 200;
pub const ELO_START: u32 = 1200;
pub const ELO_K: i64 = 32;
pub const MAX_CONF_BPS: u128 = 50; // reject prices whose confidence interval exceeds 0.5%
pub const CALL_UP: u8 = 1;
pub const CALL_DOWN: u8 = 2;
pub const SIDE_A: u8 = 1;
pub const SIDE_B: u8 = 2;

#[program]
pub mod arenacall {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        feeds: [[u8; 32]; 3], // 0 BTC/USD, 1 ETH/USD, 2 SOL/USD Pyth feed ids
        max_move_bps: u16,
        price_window_secs: i64,
        grace_secs: i64,
        min_stake: u64,
    ) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.authority = ctx.accounts.authority.key();
        c.usdc_mint = ctx.accounts.usdc_mint.key();
        c.treasury = ctx.accounts.treasury.key();
        c.feeds = feeds;
        c.max_move_bps = max_move_bps;
        c.price_window_secs = price_window_secs;
        c.grace_secs = grace_secs;
        c.min_stake = min_stake;
        c.next_round_id = 0;
        c.agent_count = 0;
        c.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn register_agent(ctx: Context<RegisterAgent>, name: [u8; 32], style: u8) -> Result<()> {
        let c = &mut ctx.accounts.config;
        let a = &mut ctx.accounts.agent;
        a.id = c.agent_count;
        a.name = name;
        a.style = style;
        a.creator = ctx.accounts.creator.key();
        a.wins = 0;
        a.losses = 0;
        a.draws = 0;
        a.elo = ELO_START;
        a.bump = ctx.bumps.agent;
        c.agent_count = c.agent_count.checked_add(1).ok_or(ArenaError::Math)?;
        Ok(())
    }

    pub fn create_round(
        ctx: Context<CreateRound>,
        market: u8,
        duration_secs: i64,
        lock_in_secs: i64,
    ) -> Result<()> {
        require!(market < 3, ArenaError::BadMarket);
        require!(matches!(duration_secs, 300 | 900 | 1800), ArenaError::BadDuration);
        require!(lock_in_secs >= 30, ArenaError::BadDuration);
        require!(
            ctx.accounts.agent_a.key() != ctx.accounts.agent_b.key(),
            ArenaError::SameAgent
        );
        let now = Clock::get()?.unix_timestamp;
        let c = &mut ctx.accounts.config;
        let r = &mut ctx.accounts.round;
        r.id = c.next_round_id;
        r.market = market;
        r.duration_secs = duration_secs;
        r.agent_a = ctx.accounts.agent_a.id;
        r.agent_b = ctx.accounts.agent_b.id;
        r.lock_ts = now.checked_add(lock_in_secs).ok_or(ArenaError::Math)?;
        r.end_ts = r.lock_ts.checked_add(duration_secs).ok_or(ArenaError::Math)?;
        r.status = Status::Open;
        r.outcome = Outcome::None;
        r.bump = ctx.bumps.round;
        c.next_round_id = c.next_round_id.checked_add(1).ok_or(ArenaError::Math)?;
        Ok(())
    }

    /// Commit an agent's call and the hash of its written reason. Before lock only, once per side.
    pub fn post_call(ctx: Context<PostCall>, side: u8, call: u8, reason_hash: [u8; 32]) -> Result<()> {
        require!(call == CALL_UP || call == CALL_DOWN, ArenaError::BadCall);
        let r = &mut ctx.accounts.round;
        require!(r.status == Status::Open, ArenaError::WrongStatus);
        require!(Clock::get()?.unix_timestamp < r.lock_ts, ArenaError::TooLate);
        let signer = ctx.accounts.signer.key();
        require!(
            signer == ctx.accounts.config.authority || signer == ctx.accounts.agent.creator,
            ArenaError::Unauthorized
        );
        match side {
            SIDE_A => {
                require!(ctx.accounts.agent.id == r.agent_a, ArenaError::WrongAgent);
                require!(r.call_a == 0, ArenaError::AlreadyCalled);
                r.call_a = call;
                r.reason_hash_a = reason_hash;
            }
            SIDE_B => {
                require!(ctx.accounts.agent.id == r.agent_b, ArenaError::WrongAgent);
                require!(r.call_b == 0, ArenaError::AlreadyCalled);
                r.call_b = call;
                r.reason_hash_b = reason_hash;
            }
            _ => return err!(ArenaError::BadSide),
        }
        Ok(())
    }

    pub fn stake(ctx: Context<Stake>, side: u8, amount: u64) -> Result<()> {
        require!(side == SIDE_A || side == SIDE_B, ArenaError::BadSide);
        require!(amount >= ctx.accounts.config.min_stake, ArenaError::StakeTooSmall);
        let r = &mut ctx.accounts.round;
        require!(r.status == Status::Open, ArenaError::WrongStatus);
        require!(Clock::get()?.unix_timestamp < r.lock_ts, ArenaError::TooLate);
        require!(r.call_a != 0 && r.call_b != 0, ArenaError::CallsNotPosted);

        let p = &mut ctx.accounts.position;
        if p.side == 0 {
            p.round = r.key();
            p.user = ctx.accounts.user.key();
            p.side = side;
            p.bump = ctx.bumps.position;
        }
        require!(p.side == side, ArenaError::OneSidePerRound);
        p.amount = p.amount.checked_add(amount).ok_or(ArenaError::Math)?;
        if side == SIDE_A {
            r.pool_a = r.pool_a.checked_add(amount).ok_or(ArenaError::Math)?;
        } else {
            r.pool_b = r.pool_b.checked_add(amount).ok_or(ArenaError::Math)?;
        }

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            amount,
        )
    }

    /// Anyone can lock once lock_ts has passed. Records the start price from Pyth.
    pub fn lock_round(ctx: Context<LockRound>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let cfg = &ctx.accounts.config;
        let r = &mut ctx.accounts.round;
        require!(r.status == Status::Open, ArenaError::WrongStatus);
        require!(now >= r.lock_ts, ArenaError::TooEarly);
        require!(now <= r.lock_ts + cfg.grace_secs, ArenaError::TooLate); // else refund_stale

        // Same call on both sides: nobody can beat anybody. Refund without needing a price.
        if r.call_a == 0 || r.call_b == 0 || r.call_a == r.call_b {
            r.status = Status::Void;
            return Ok(());
        }
        let (price, expo) = read_price(
            &ctx.accounts.price_update,
            &cfg.feeds[r.market as usize],
            r.lock_ts,
            cfg.price_window_secs,
        )?;
        r.start_price = price;
        r.expo = expo;
        r.status = Status::Locked;
        Ok(())
    }

    /// Anyone can settle once end_ts has passed. Records the end price, pays fees, updates agents.
    pub fn settle_round(ctx: Context<SettleRound>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let cfg = &ctx.accounts.config;
        let r = &mut ctx.accounts.round;
        require!(r.status == Status::Locked, ArenaError::WrongStatus);
        require!(now >= r.end_ts, ArenaError::TooEarly);
        require!(now <= r.end_ts + cfg.grace_secs, ArenaError::TooLate); // else refund_stale
        require!(ctx.accounts.agent_a.id == r.agent_a, ArenaError::WrongAgent);
        require!(ctx.accounts.agent_b.id == r.agent_b, ArenaError::WrongAgent);

        let (end_price, expo) = read_price(
            &ctx.accounts.price_update,
            &cfg.feeds[r.market as usize],
            r.end_ts,
            cfg.price_window_secs,
        )?;
        require!(expo == r.expo, ArenaError::BadPrice);
        r.end_price = end_price;

        // Outlier guard: a move beyond max_move_bps is treated as a bad oracle print.
        let start = r.start_price as i128;
        let moved = (end_price as i128 - start).unsigned_abs();
        if moved * (BPS as u128) / (start.unsigned_abs().max(1)) > cfg.max_move_bps as u128 {
            r.status = Status::Void;
            return Ok(());
        }

        r.status = Status::Settled;
        if end_price == r.start_price {
            r.outcome = Outcome::Draw;
            ctx.accounts.agent_a.draws += 1;
            ctx.accounts.agent_b.draws += 1;
            return Ok(());
        }

        let up = end_price > r.start_price;
        let winning_call = if up { CALL_UP } else { CALL_DOWN };
        let a_wins = r.call_a == winning_call;
        r.outcome = if a_wins { Outcome::A } else { Outcome::B };

        // Agent record and Elo depend on the call, not on how much was staked.
        let (w, l) = if a_wins {
            (&mut ctx.accounts.agent_a, &mut ctx.accounts.agent_b)
        } else {
            (&mut ctx.accounts.agent_b, &mut ctx.accounts.agent_a)
        };
        let (we, le) = elo_update(w.elo, l.elo);
        w.elo = we;
        l.elo = le;
        w.wins += 1;
        l.losses += 1;
        let winner_creator = w.creator;

        // Fees come out of the matched pot only.
        let matched = r.pool_a.min(r.pool_b) as u128;
        let protocol = matched * PROTOCOL_FEE_BPS / BPS;
        let creator = matched * CREATOR_FEE_BPS / BPS;
        r.winner_pot = (matched - protocol - creator) as u64;

        if matched > 0 {
            require!(
                ctx.accounts.creator_token.owner == winner_creator,
                ArenaError::WrongCreatorAccount
            );
            let id = r.id.to_le_bytes();
            let seeds: &[&[u8]] = &[b"round", id.as_ref(), &[r.bump]];
            let signer = &[seeds];
            for (to, amt) in [
                (ctx.accounts.treasury.to_account_info(), protocol as u64),
                (ctx.accounts.creator_token.to_account_info(), creator as u64),
            ] {
                if amt > 0 {
                    token::transfer(
                        CpiContext::new_with_signer(
                            ctx.accounts.token_program.to_account_info(),
                            Transfer {
                                from: ctx.accounts.vault.to_account_info(),
                                to,
                                authority: r.to_account_info(),
                            },
                            signer,
                        ),
                        amt,
                    )?;
                }
            }
        }
        Ok(())
    }

    /// If nobody locked or settled in time (oracle outage, keeper down), anyone can refund the round.
    pub fn refund_stale(ctx: Context<RefundStale>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let grace = ctx.accounts.config.grace_secs;
        let r = &mut ctx.accounts.round;
        let deadline = match r.status {
            Status::Open => r.lock_ts,
            Status::Locked => r.end_ts,
            _ => return err!(ArenaError::WrongStatus),
        };
        require!(now > deadline + grace, ArenaError::TooEarly);
        r.status = Status::Void;
        Ok(())
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let r = &ctx.accounts.round;
        let p = &mut ctx.accounts.position;
        require!(!p.claimed, ArenaError::AlreadyClaimed);
        let amount = payout(r, p.side, p.amount)?;
        p.claimed = true;
        if amount == 0 {
            return Ok(());
        }
        let id = r.id.to_le_bytes();
        let seeds: &[&[u8]] = &[b"round", id.as_ref(), &[r.bump]];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.vault.to_account_info(),
                    to: ctx.accounts.user_token.to_account_info(),
                    authority: r.to_account_info(),
                },
                &[seeds],
            ),
            amount,
        )
    }
}

// ---------- helpers ----------

/// Reads a Pyth price. The update must be fully verified (guardian quorum), published in
/// [target_ts, target_ts + window], have a tight confidence interval and a positive price.
fn read_price(
    update: &Account<PriceUpdateV2>,
    feed_id: &[u8; 32],
    target_ts: i64,
    window: i64,
) -> Result<(i64, i32)> {
    require!(
        matches!(update.verification_level, VerificationLevel::Full),
        ArenaError::BadPrice
    );
    let p = update
        .get_price_unchecked(feed_id)
        .map_err(|_| error!(ArenaError::BadPrice))?;
    require!(
        p.publish_time >= target_ts && p.publish_time <= target_ts + window,
        ArenaError::BadPrice
    );
    require!(p.price > 0, ArenaError::BadPrice);
    require!(
        (p.conf as u128) * BPS <= (p.price as u128) * MAX_CONF_BPS,
        ArenaError::BadPrice
    );
    Ok((p.price, p.exponent))
}

/// Pro-rata payout. Mirrors web/lib/payout.ts.
fn payout(r: &Round, side: u8, stake: u64) -> Result<u64> {
    match (r.status, r.outcome) {
        (Status::Void, _) | (Status::Settled, Outcome::Draw) => Ok(stake),
        (Status::Settled, Outcome::A) | (Status::Settled, Outcome::B) => {
            let win_side = if r.outcome == Outcome::A { SIDE_A } else { SIDE_B };
            let (w, l) = if win_side == SIDE_A { (r.pool_a, r.pool_b) } else { (r.pool_b, r.pool_a) };
            let matched = w.min(l) as u128;
            let stake = stake as u128;
            if side == win_side {
                let profit = stake * (r.winner_pot as u128) / (w as u128).max(1);
                Ok((stake + profit) as u64)
            } else {
                // only the unmatched part of a losing stake is returned
                Ok((stake * (l as u128 - matched) / (l as u128).max(1)) as u64)
            }
        }
        _ => err!(ArenaError::WrongStatus),
    }
}

/// Elo with K=32. The logistic expected score is approximated linearly (E ~ 0.5 + diff/1000,
/// clamped to [0.05, 0.95]) so it needs no floating point on-chain.
fn elo_update(winner: u32, loser: u32) -> (u32, u32) {
    let diff = winner as i64 - loser as i64;
    let e = (500 + diff).clamp(50, 950); // permille
    let delta = ELO_K * (1000 - e) / 1000;
    ((winner as i64 + delta) as u32, (loser as i64 - delta).max(100) as u32)
}

// ---------- accounts ----------

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub authority: Pubkey,
    pub usdc_mint: Pubkey,
    pub treasury: Pubkey,
    pub feeds: [[u8; 32]; 3],
    pub max_move_bps: u16,
    pub price_window_secs: i64,
    pub grace_secs: i64,
    pub min_stake: u64,
    pub next_round_id: u64,
    pub agent_count: u16,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Agent {
    pub id: u16,
    pub name: [u8; 32],
    pub style: u8,
    pub creator: Pubkey,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    pub elo: u32,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum Status { Open, Locked, Settled, Void }

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum Outcome { None, A, B, Draw }

#[account]
#[derive(InitSpace)]
pub struct Round {
    pub id: u64,
    pub market: u8,
    pub duration_secs: i64,
    pub agent_a: u16,
    pub agent_b: u16,
    pub lock_ts: i64,
    pub end_ts: i64,
    pub call_a: u8,
    pub call_b: u8,
    pub reason_hash_a: [u8; 32],
    pub reason_hash_b: [u8; 32],
    pub start_price: i64,
    pub end_price: i64,
    pub expo: i32,
    pub pool_a: u64,
    pub pool_b: u64,
    pub winner_pot: u64,
    pub status: Status,
    pub outcome: Outcome,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub round: Pubkey,
    pub user: Pubkey,
    pub side: u8,
    pub amount: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(token::mint = usdc_mint)]
    pub treasury: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RegisterAgent<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(init, payer = creator, space = 8 + Agent::INIT_SPACE,
        seeds = [b"agent", config.agent_count.to_le_bytes().as_ref()], bump)]
    pub agent: Account<'info, Agent>,
    #[account(mut)]
    pub creator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateRound<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = authority, has_one = usdc_mint)]
    pub config: Account<'info, Config>,
    #[account(init, payer = authority, space = 8 + Round::INIT_SPACE,
        seeds = [b"round", config.next_round_id.to_le_bytes().as_ref()], bump)]
    pub round: Account<'info, Round>,
    #[account(init, payer = authority, seeds = [b"vault", round.key().as_ref()], bump,
        token::mint = usdc_mint, token::authority = round)]
    pub vault: Account<'info, TokenAccount>,
    pub agent_a: Account<'info, Agent>,
    pub agent_b: Account<'info, Agent>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PostCall<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"round", round.id.to_le_bytes().as_ref()], bump = round.bump)]
    pub round: Account<'info, Round>,
    pub agent: Account<'info, Agent>,
    pub signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct Stake<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = usdc_mint)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"round", round.id.to_le_bytes().as_ref()], bump = round.bump)]
    pub round: Account<'info, Round>,
    #[account(mut, seeds = [b"vault", round.key().as_ref()], bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(init_if_needed, payer = user, space = 8 + Position::INIT_SPACE,
        seeds = [b"position", round.key().as_ref(), user.key().as_ref()], bump)]
    pub position: Account<'info, Position>,
    #[account(mut, token::mint = usdc_mint, token::authority = user)]
    pub user_token: Account<'info, TokenAccount>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut)]
    pub user: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct LockRound<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"round", round.id.to_le_bytes().as_ref()], bump = round.bump)]
    pub round: Account<'info, Round>,
    pub price_update: Account<'info, PriceUpdateV2>,
}

#[derive(Accounts)]
pub struct SettleRound<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = treasury)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"round", round.id.to_le_bytes().as_ref()], bump = round.bump)]
    pub round: Account<'info, Round>,
    #[account(mut, seeds = [b"vault", round.key().as_ref()], bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut)]
    pub agent_a: Account<'info, Agent>,
    #[account(mut)]
    pub agent_b: Account<'info, Agent>,
    pub price_update: Account<'info, PriceUpdateV2>,
    #[account(mut)]
    pub treasury: Account<'info, TokenAccount>,
    /// Token account of the winning agent's creator (owner checked in the handler).
    #[account(mut, token::mint = config.usdc_mint)]
    pub creator_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct RefundStale<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"round", round.id.to_le_bytes().as_ref()], bump = round.bump)]
    pub round: Account<'info, Round>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(seeds = [b"round", round.id.to_le_bytes().as_ref()], bump = round.bump)]
    pub round: Account<'info, Round>,
    #[account(mut, seeds = [b"vault", round.key().as_ref()], bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, seeds = [b"position", round.key().as_ref(), user.key().as_ref()], bump = position.bump,
        has_one = user)]
    pub position: Account<'info, Position>,
    #[account(mut, token::authority = user)]
    pub user_token: Account<'info, TokenAccount>,
    pub user: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

#[error_code]
pub enum ArenaError {
    #[msg("Math overflow")] Math,
    #[msg("Unknown market")] BadMarket,
    #[msg("Unsupported duration")] BadDuration,
    #[msg("Agents must differ")] SameAgent,
    #[msg("Call must be UP or DOWN")] BadCall,
    #[msg("Side must be A or B")] BadSide,
    #[msg("Round is in the wrong status")] WrongStatus,
    #[msg("Too late for this action")] TooLate,
    #[msg("Too early for this action")] TooEarly,
    #[msg("Not allowed to post this call")] Unauthorized,
    #[msg("Agent is not in this round")] WrongAgent,
    #[msg("Call already posted")] AlreadyCalled,
    #[msg("Both calls must be posted before staking")] CallsNotPosted,
    #[msg("Stake below minimum")] StakeTooSmall,
    #[msg("One side per round")] OneSidePerRound,
    #[msg("Price rejected: not fully verified, stale, out of window, wide confidence or non-positive")] BadPrice,
    #[msg("Creator token account has the wrong owner")] WrongCreatorAccount,
    #[msg("Already claimed")] AlreadyClaimed,
}

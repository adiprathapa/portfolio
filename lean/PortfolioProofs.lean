/-
  Formal Lean 4 verification of core invariants used across adiprathapa.space:
  1. Arcade leaderboard personal-best monotonicity & idempotency (`api/leaderboard.ts`, `src/lib/arcadeScores.ts`)
  2. Per-player tag ownership lock (`HSETNX` anti-hijack / anti-overwrite model in `api/leaderboard.ts`)
  3. Bounded Redis leaderboard storage (`MAX_ENTRIES = 25`)
  4. 404 Lane Runner guaranteed-fair wave generation (`public/404-runner.js`)
  5. Rust/WASM shallow-water velocity damping & particle capacity bounds (`rust/sim/src/lib.rs`)

  Zero external dependencies (pure Lean 4 core) and zero `sorry`.
  Verify with: `lean lean/PortfolioProofs.lean`
-/

namespace PortfolioProofs

/-! ## 1. Leaderboard Best-Score Monotonicity & Idempotency -/

def updateBest (higherIsBetter : Bool) (prev next : Nat) : Nat :=
  if higherIsBetter then
    if next > prev then next else prev
  else
    if next < prev then next else prev

/-- For higher-is-better games (Snake, Stickers, Photo Toss, 404 Runner),
    updating a player's score never downgrades their personal best. -/
theorem leaderboard_best_monotone_high (prev next : Nat) :
    updateBest true prev next ≥ prev := by
  unfold updateBest
  simp only [ite_true]
  split <;> omega

/-- For lower-is-better games (Memory Match, Card Platformer, Podium Reflex),
    updating a player's score never worsens (increases) their personal best. -/
theorem leaderboard_best_monotone_low (prev next : Nat) :
    updateBest false prev next ≤ prev := by
  unfold updateBest
  simp only [Bool.false_eq_true, ite_false]
  split <;> omega

/-- Re-submitting the exact same score is idempotent for both scoring modes. -/
theorem leaderboard_idempotent (higherIsBetter : Bool) (score : Nat) :
    updateBest higherIsBetter score score = score := by
  cases higherIsBetter <;> simp [updateBest]

/-! ## 2. Per-Player Tag Ownership Lock (`arcade:v1:owners` HSETNX Model) -/

abbrev Tag := String
abbrev TokenHash := String
abbrev OwnerMap := Tag → Option TokenHash
abbrev ScoreMap := Tag → Option Nat

/-- Atomic `HSETNX` claim-or-verify model matching `claimOrVerifyTag` in `api/leaderboard.ts`. -/
def claimOrVerify (owners : OwnerMap) (tag : Tag) (caller : TokenHash) : Option OwnerMap :=
  match owners tag with
  | some existing =>
      if existing = caller then some owners else none
  | none =>
      some (fun t => if t = tag then some caller else owners t)

/-- Guarded leaderboard submission: rejects writes from non-owners without modifying scores. -/
def submitScore
    (owners : OwnerMap)
    (scores : ScoreMap)
    (higherIsBetter : Bool)
    (tag : Tag)
    (caller : TokenHash)
    (score : Nat) : Option (OwnerMap × ScoreMap) :=
  match claimOrVerify owners tag caller with
  | none => none
  | some owners' =>
      let nextScore :=
        match scores tag with
        | none => score
        | some prev => updateBest higherIsBetter prev score
      some (owners', fun t => if t = tag then some nextScore else scores t)

/-- Once a tag is owned by `owner`, no distinct caller (`caller ≠ owner`) can claim it. -/
theorem owner_lock_prevents_hijack
    (owners : OwnerMap) (tag : Tag) (owner caller : TokenHash)
    (hOwned : owners tag = some owner)
    (hDiff : owner ≠ caller) :
    claimOrVerify owners tag caller = none := by
  simp [claimOrVerify, hOwned, hDiff]

/-- Once a tag is owned by `owner`, a distinct caller cannot submit or overwrite their score. -/
theorem owner_lock_preserves_score
    (owners : OwnerMap) (scores : ScoreMap) (higher : Bool)
    (tag : Tag) (owner caller : TokenHash) (score : Nat)
    (hOwned : owners tag = some owner)
    (hDiff : owner ≠ caller) :
    submitScore owners scores higher tag caller score = none := by
  simp [submitScore, owner_lock_prevents_hijack owners tag owner caller hOwned hDiff]

/-- Claiming an unowned tag assigns ownership exclusively to the claiming caller. -/
theorem first_claim_grants_ownership
    (owners : OwnerMap) (tag : Tag) (caller : TokenHash)
    (hFree : owners tag = none) :
    ∃ owners', claimOrVerify owners tag caller = some owners' ∧ owners' tag = some caller := by
  refine ⟨fun t => if t = tag then some caller else owners t, ?_, ?_⟩
  · simp [claimOrVerify, hFree]
  · simp

/-! ## 3. Bounded Redis Storage (`MAX_ENTRIES = 25`) -/

def MAX_ENTRIES : Nat := 25

/-- Slicing to `MAX_ENTRIES` guarantees every per-game board stays strictly bounded. -/
theorem leaderboard_capacity_bounded {α : Type} (entries : List α) :
    (entries.take MAX_ENTRIES).length ≤ MAX_ENTRIES := by
  simp only [List.length_take]
  exact Nat.min_le_left _ _

/-! ## 4. 404 Lane Runner Guaranteed-Fair Wave Invariant -/

/-- Models `otherLanes = [0, 1, 2].filter (· ≠ safeLane)` from `public/404-runner.js`. -/
def hazardLanes (safeLane : Nat) : List Nat :=
  [0, 1, 2].filter (fun l => decide (l ≠ safeLane))

/-- Every valid 3-lane wave (`safeLane < 3`) never places a hazard in `safeLane`. -/
theorem runner_wave_safe_lane_clear (safeLane : Nat) (h : safeLane < 3) :
    safeLane ∉ hazardLanes safeLane := by
  match safeLane with
  | 0 => decide
  | 1 => decide
  | 2 => decide
  | n + 3 => omega

/-- Every valid 3-lane wave places at most 2 hazards, leaving at least 1 open lane. -/
theorem runner_wave_has_open_lane (safeLane : Nat) (h : safeLane < 3) :
    (hazardLanes safeLane).length = 2 := by
  match safeLane with
  | 0 => decide
  | 1 => decide
  | 2 => decide
  | n + 3 => omega

/-! ## 5. Rust/WASM Physics Stability & Buffer Safety (`rust/sim/src/lib.rs`) -/

def MAX_PARTICLES : Nat := 256

/-- Clamping particle count in `step_particles` guarantees in-bounds linear-memory access. -/
def clampParticles (count : Nat) : Nat :=
  if count > MAX_PARTICLES then MAX_PARTICLES else count

theorem particle_count_bounded (count : Nat) :
    clampParticles count ≤ MAX_PARTICLES := by
  unfold clampParticles
  split <;> omega

/-- Discrete fixed-point model of `DAMPING = 0.978` from `rust/sim/src/lib.rs`.
    For any positive velocity magnitude `v ≥ 1`, one damping step strictly contracts `v`. -/
def dampStep (v : Nat) : Nat :=
  (v * 978) / 1000

theorem damping_strictly_contracts (v : Nat) (hv : v ≥ 1) :
    dampStep v < v := by
  unfold dampStep
  omega

/-- Damping preserves zero equilibrium (`dampStep 0 = 0`). -/
theorem damping_zero_equilibrium : dampStep 0 = 0 := by
  rfl

end PortfolioProofs

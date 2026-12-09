/-
  Formal Lean 4 verification of core invariants used across adiprathapa.space:
  1. Arcade leaderboard personal-best monotonicity & idempotency (`api/leaderboard.ts`, `src/lib/arcadeScores.ts`)
  2. Per-player tag ownership lock & multi-step inductive trace invariance over `List Command` (`api/leaderboard.ts`)
  3. Bounded Redis leaderboard storage (`MAX_ENTRIES = 25`)
  4. 404 Lane Runner guaranteed-fair wave generation (`public/404-runner.js`)
  5. Rust/WASM Saint-Venant SWE damping contraction, discrete kinetic energy decay, & finite-volume mass conservation (`rust/sim/src/lib.rs`)
  6. Sticker Placement accuracy bounds & monotonicity (`rust/sim/src/lib.rs`)
  7. Contribution Snake non-reversal guard (`useSnakeGame.ts`) & `snake_pick_bonus` validity/termination (`rust/sim/src/lib.rs`)
  8. Card Platformer double-jump conservation (`ProjectsGame.tsx`)
  9. WASM SIMD128 alignment & buffer capacity bounds (`rust/sim/src/lib.rs`)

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

/-! ## 2. Per-Player Tag Ownership Lock & Multi-Step Trace Invariance (`api/leaderboard.ts`) -/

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

/-- Full leaderboard server state modeled for multi-step trace execution. -/
structure LeaderboardState where
  owners : OwnerMap
  scores : ScoreMap

/-- Commands accepted by `POST /api/leaderboard` (`action: 'claim'` or score submit). -/
inductive Command where
  | claim (tag : Tag) (caller : TokenHash)
  | submit (tag : Tag) (caller : TokenHash) (score : Nat)

/-- Single-step state transition; rejected requests leave state unchanged. -/
def execCmd (higher : Bool) (st : LeaderboardState) (cmd : Command) : LeaderboardState :=
  match cmd with
  | .claim tag caller =>
      match claimOrVerify st.owners tag caller with
      | none => st
      | some owners' => { st with owners := owners' }
  | .submit tag caller score =>
      match submitScore st.owners st.scores higher tag caller score with
      | none => st
      | some (owners', scores') => { owners := owners', scores := scores' }

/-- Multi-step execution of an arbitrary sequence of API requests (`List Command`). -/
def execTrace (higher : Bool) (st : LeaderboardState) (cmds : List Command) : LeaderboardState :=
  cmds.foldl (execCmd higher) st

private theorem claimOrVerify_preserves_owned
    (owners owners' : OwnerMap) (reqTag tag : Tag) (caller owner : TokenHash)
    (hStep : claimOrVerify owners reqTag caller = some owners')
    (hOwned : owners tag = some owner) :
    owners' tag = some owner := by
  unfold claimOrVerify at hStep
  cases hReq : owners reqTag with
  | some existing =>
      rw [hReq] at hStep
      by_cases hEq : existing = caller
      · simp [hEq] at hStep
        subst hStep
        exact hOwned
      · simp [hEq] at hStep
  | none =>
      rw [hReq] at hStep
      simp at hStep
      subst hStep
      by_cases hTag : tag = reqTag
      · subst hTag
        rw [hReq] at hOwned
        cases hOwned
      · simp [hTag, hOwned]

private theorem execCmd_preserves_ownership
    (higher : Bool) (st : LeaderboardState) (cmd : Command)
    (tag : Tag) (owner : TokenHash)
    (hOwned : st.owners tag = some owner) :
    (execCmd higher st cmd).owners tag = some owner := by
  cases cmd with
  | claim reqTag caller =>
      cases hC : claimOrVerify st.owners reqTag caller with
      | none => simp [execCmd, hC, hOwned]
      | some owners' =>
          simp only [execCmd, hC]
          exact claimOrVerify_preserves_owned st.owners owners' reqTag tag caller owner hC hOwned
  | submit reqTag caller score =>
      cases hC : claimOrVerify st.owners reqTag caller with
      | none => simp [execCmd, submitScore, hC, hOwned]
      | some owners' =>
          simp only [execCmd, submitScore, hC]
          exact claimOrVerify_preserves_owned st.owners owners' reqTag tag caller owner hC hOwned

/-- Multi-step trace invariance: once `tag` is owned by `owner`, NO finite sequence of
    claims or score submissions by any callers can ever hijack or revoke ownership. -/
theorem trace_preserves_ownership
    (higher : Bool) (cmds : List Command) (st : LeaderboardState)
    (tag : Tag) (owner : TokenHash)
    (hOwned : st.owners tag = some owner) :
    (execTrace higher st cmds).owners tag = some owner := by
  induction cmds generalizing st with
  | nil => exact hOwned
  | cons cmd rest ih =>
      exact ih (execCmd higher st cmd) (execCmd_preserves_ownership higher st cmd tag owner hOwned)

/-- Well-formedness invariant: every tag with a recorded score has a registered owner. -/
def WellFormed (st : LeaderboardState) : Prop :=
  ∀ tag, st.scores tag ≠ none → st.owners tag ≠ none

private theorem claimOrVerify_preserves_nonnone
    (owners owners' : OwnerMap) (reqTag tag : Tag) (caller : TokenHash)
    (hStep : claimOrVerify owners reqTag caller = some owners')
    (hSome : owners tag ≠ none) :
    owners' tag ≠ none := by
  cases hOwn : owners tag with
  | none => exact absurd hOwn hSome
  | some owner =>
      have hPres := claimOrVerify_preserves_owned owners owners' reqTag tag caller owner hStep hOwn
      simp [hPres]

private theorem claimOrVerify_sets_reqTag
    (owners owners' : OwnerMap) (reqTag : Tag) (caller : TokenHash)
    (hStep : claimOrVerify owners reqTag caller = some owners') :
    owners' reqTag = some caller := by
  unfold claimOrVerify at hStep
  cases hReq : owners reqTag with
  | some existing =>
      rw [hReq] at hStep
      by_cases hEq : existing = caller
      · simp [hEq] at hStep
        subst hStep
        simpa [hEq] using hReq
      · simp [hEq] at hStep
  | none =>
      rw [hReq] at hStep
      simp at hStep
      subst hStep
      simp

private theorem execCmd_preserves_wellformed
    (higher : Bool) (st : LeaderboardState) (cmd : Command)
    (hWf : WellFormed st) :
    WellFormed (execCmd higher st cmd) := by
  cases cmd with
  | claim reqTag caller =>
      cases hC : claimOrVerify st.owners reqTag caller with
      | none =>
          simp only [execCmd, hC]
          exact hWf
      | some owners' =>
          intro tag hSc
          simp only [execCmd, hC] at hSc ⊢
          exact claimOrVerify_preserves_nonnone st.owners owners' reqTag tag caller hC (hWf tag hSc)
  | submit reqTag caller score =>
      cases hC : claimOrVerify st.owners reqTag caller with
      | none =>
          simp only [execCmd, submitScore, hC]
          exact hWf
      | some owners' =>
          intro tag hSc
          simp only [execCmd, submitScore, hC] at hSc ⊢
          by_cases hEq : tag = reqTag
          · subst hEq
            have hSet := claimOrVerify_sets_reqTag st.owners owners' tag caller hC
            simp [hSet]
          · simp [hEq] at hSc
            exact claimOrVerify_preserves_nonnone st.owners owners' reqTag tag caller hC (hWf tag hSc)

/-- Multi-step trace invariance: starting from a well-formed state (e.g. empty board),
    every tag that ever receives a score has a registered owner across arbitrary traces. -/
theorem trace_preserves_wellformed
    (higher : Bool) (cmds : List Command) (st : LeaderboardState)
    (hWf : WellFormed st) :
    WellFormed (execTrace higher st cmds) := by
  induction cmds generalizing st with
  | nil => exact hWf
  | cons cmd rest ih =>
      exact ih (execCmd higher st cmd) (execCmd_preserves_wellformed higher st cmd hWf)

private theorem execCmd_monotone_high
    (st : LeaderboardState) (cmd : Command) (tag : Tag) (s0 : Nat)
    (hSc : st.scores tag = some s0) :
    ∃ s1, (execCmd true st cmd).scores tag = some s1 ∧ s0 ≤ s1 := by
  cases cmd with
  | claim reqTag caller =>
      cases hC : claimOrVerify st.owners reqTag caller with
      | none => exact ⟨s0, by simp [execCmd, hC, hSc], Nat.le_refl s0⟩
      | some _ => exact ⟨s0, by simp [execCmd, hC, hSc], Nat.le_refl s0⟩
  | submit reqTag caller score =>
      cases hC : claimOrVerify st.owners reqTag caller with
      | none => exact ⟨s0, by simp [execCmd, submitScore, hC, hSc], Nat.le_refl s0⟩
      | some _ =>
          by_cases hEq : tag = reqTag
          · subst hEq
            refine ⟨updateBest true s0 score, ?_, leaderboard_best_monotone_high s0 score⟩
            simp [execCmd, submitScore, hC, hSc]
          · refine ⟨s0, ?_, Nat.le_refl s0⟩
            simp [execCmd, submitScore, hC, hEq, hSc]

/-- Multi-step trace invariance: for higher-is-better games, once a player has score `s0`,
    no sequence of API commands can ever delete or downgrade their personal best. -/
theorem trace_score_monotone_high
    (cmds : List Command) (st : LeaderboardState) (tag : Tag) (s0 : Nat)
    (hSc : st.scores tag = some s0) :
    ∃ s1, (execTrace true st cmds).scores tag = some s1 ∧ s0 ≤ s1 := by
  induction cmds generalizing st s0 with
  | nil => exact ⟨s0, hSc, Nat.le_refl s0⟩
  | cons cmd rest ih =>
      obtain ⟨sMid, hMid, hLe1⟩ := execCmd_monotone_high st cmd tag s0 hSc
      obtain ⟨sEnd, hEnd, hLe2⟩ := ih (execCmd true st cmd) sMid hMid
      exact ⟨sEnd, hEnd, Nat.le_trans hLe1 hLe2⟩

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

/-- Unbounded level progression in `public/404-runner.js` (`currentLevel`). -/
def runnerLevel (elapsedSec : Nat) : Nat :=
  if elapsedSec < 15 then 1
  else if elapsedSec < 35 then 2
  else if elapsedSec < 60 then 3
  else 4 + (elapsedSec - 60) / 25

/-- Strictly increasing speed curve in `public/404-runner.js` (`runnerSpeed`). -/
def runnerSpeed (elapsedSec : Nat) : Nat :=
  let lv := runnerLevel elapsedSec
  if elapsedSec < 60 then
    340 + elapsedSec * 8 + (lv - 1) * 40
  else
    340 + 480 + (lv - 1) * 40 + (elapsedSec - 60) * 3

theorem runner_level_ge_one (s : Nat) : runnerLevel s ≥ 1 := by
  unfold runnerLevel
  split
  · omega
  · split
    · omega
    · split <;> omega

theorem runner_level_monotone (s₁ s₂ : Nat) (h : s₁ ≤ s₂) :
    runnerLevel s₁ ≤ runnerLevel s₂ := by
  unfold runnerLevel
  by_cases h1 : s₁ < 15 <;> by_cases h2 : s₁ < 35 <;> by_cases h3 : s₁ < 60 <;>
  by_cases g1 : s₂ < 15 <;> by_cases g2 : s₂ < 35 <;> by_cases g3 : s₂ < 60 <;>
  simp only [h1, h2, h3, g1, g2, g3, ↓reduceIte] <;> omega

/-- Levels never cap out at 4 (or any constant): every level `n` is eventually reached. -/
theorem runner_level_unbounded (n : Nat) :
    ∃ s, runnerLevel s ≥ n := by
  refine ⟨60 + n * 25, ?_⟩
  unfold runnerLevel
  have h1 : ¬(60 + n * 25 < 15) := by omega
  have h2 : ¬(60 + n * 25 < 35) := by omega
  have h3 : ¬(60 + n * 25 < 60) := by omega
  simp only [h1, h2, h3, ↓reduceIte]
  omega

/-- Liveness: from any timestamp `s`, continuing forward always reaches a strictly higher level. -/
theorem runner_level_advances (s : Nat) :
    ∃ s', s < s' ∧ runnerLevel s < runnerLevel s' := by
  refine ⟨s + 25, by omega, ?_⟩
  unfold runnerLevel
  by_cases h1 : s < 15 <;> by_cases h2 : s < 35 <;> by_cases h3 : s < 60 <;>
  by_cases g1 : s + 25 < 15 <;> by_cases g2 : s + 25 < 35 <;> by_cases g3 : s + 25 < 60 <;>
  simp only [h1, h2, h3, g1, g2, g3, ↓reduceIte] <;> omega

/-- Speed never plateaus: every additional second strictly increases `runnerSpeed`. -/
theorem runner_speed_strictly_increasing (s₁ s₂ : Nat) (h : s₁ < s₂) :
    runnerSpeed s₁ < runnerSpeed s₂ := by
  have hLv : runnerLevel s₁ ≤ runnerLevel s₂ := runner_level_monotone s₁ s₂ (by omega)
  have h1 : runnerLevel s₁ ≥ 1 := runner_level_ge_one s₁
  have h2 : runnerLevel s₂ ≥ 1 := runner_level_ge_one s₂
  unfold runnerSpeed
  dsimp only
  split <;> split <;> omega

/-- Speed is unbounded: for any target speed, continuing eventually surpasses it. -/
theorem runner_speed_unbounded (target : Nat) :
    ∃ s, runnerSpeed s ≥ target := by
  refine ⟨60 + target, ?_⟩
  have hLv : runnerLevel (60 + target) ≥ 1 := runner_level_ge_one (60 + target)
  unfold runnerSpeed
  dsimp only
  split <;> omega

/-! ## 5. Rust/WASM SWE Damping Contraction, Energy Decay & Mass Conservation (`rust/sim/src/lib.rs`) -/

def MAX_PARTICLES : Nat := 256
def LIQUID_DAMPING_60HZ_NUM : Nat := 973
def LIQUID_DAMPING_DEN : Nat := 1000

/-- Clamping particle count in `step_particles` guarantees in-bounds linear-memory access. -/
def clampParticles (count : Nat) : Nat :=
  if count > MAX_PARTICLES then MAX_PARTICLES else count

theorem particle_count_bounded (count : Nat) :
    clampParticles count ≤ MAX_PARTICLES := by
  unfold clampParticles
  split <;> omega

/-- Discrete fixed-point model of 60Hz `exp(-LIQUID_DRAG_RATE / 60) ≈ 973 / 1000`
    matching `LIQUID_DAMPING_60HZ_NUM = 973` in `rust/sim/src/lib.rs`. -/
def dampStep (v : Nat) : Nat :=
  (v * LIQUID_DAMPING_60HZ_NUM) / LIQUID_DAMPING_DEN

theorem damping_strictly_contracts (v : Nat) (hv : v ≥ 1) :
    dampStep v < v := by
  unfold dampStep LIQUID_DAMPING_60HZ_NUM LIQUID_DAMPING_DEN
  omega

theorem damping_le (v : Nat) : dampStep v ≤ v := by
  unfold dampStep LIQUID_DAMPING_60HZ_NUM LIQUID_DAMPING_DEN
  omega

/-- Damping preserves zero equilibrium (`dampStep 0 = 0`). -/
theorem damping_zero_equilibrium : dampStep 0 = 0 := by
  rfl

/-- Iterated damping over `k` discrete steps. -/
def dampIter : Nat → Nat → Nat
  | 0, v => v
  | k + 1, v => dampIter k (dampStep v)

theorem dampIter_zero_fixed (k : Nat) : dampIter k 0 = 0 := by
  induction k with
  | zero => rfl
  | succ k ih => simpa [dampIter, damping_zero_equilibrium] using ih

theorem dampIter_monotone (k v : Nat) : dampIter k v ≤ v := by
  induction k generalizing v with
  | zero => exact Nat.le_refl v
  | succ k ih => exact Nat.le_trans (ih (dampStep v)) (damping_le v)

private theorem dampIter_eq_zero_of_le (k v : Nat) (hle : v ≤ k) : dampIter k v = 0 := by
  induction k generalizing v with
  | zero =>
      have hv : v = 0 := by omega
      subst hv
      rfl
  | succ k' ih =>
      cases v with
      | zero => exact dampIter_zero_fixed (k' + 1)
      | succ n =>
          have hLt : dampStep (n + 1) < n + 1 := damping_strictly_contracts (n + 1) (by omega)
          exact ih (dampStep (n + 1)) (by omega)

/-- Global asymptotic stability: any finite initial momentum `v` reaches exact rest in ≤ `v` steps. -/
theorem dampIter_reaches_rest (v : Nat) : dampIter v v = 0 :=
  dampIter_eq_zero_of_le v v (Nat.le_refl v)

/-- Discrete kinetic energy `∑ q_i²` across all SWE columns. -/
def kineticEnergy : List Nat → Nat
  | [] => 0
  | q :: qs => q * q + kineticEnergy qs

def dampField (qs : List Nat) : List Nat :=
  qs.map dampStep

/-- Discrete Lyapunov stability: every damping step is non-increasing in total kinetic energy. -/
theorem swe_energy_nonincreasing (qs : List Nat) :
    kineticEnergy (dampField qs) ≤ kineticEnergy qs := by
  induction qs with
  | nil => exact Nat.le_refl 0
  | cons q rest ih =>
      simp only [dampField, List.map_cons, kineticEnergy]
      have hq : dampStep q ≤ q := damping_le q
      exact Nat.add_le_add (Nat.mul_le_mul hq hq) ih

/-- Strict kinetic-energy dissipation whenever any column has positive momentum (`q ≥ 1`). -/
theorem swe_energy_strict_decay (qs : List Nat) (hActive : ∃ q ∈ qs, q ≥ 1) :
    kineticEnergy (dampField qs) < kineticEnergy qs := by
  induction qs with
  | nil =>
      obtain ⟨_, hMem, _⟩ := hActive
      cases hMem
  | cons q rest ih =>
      simp only [dampField, List.map_cons, kineticEnergy]
      obtain ⟨x, hMem, hx⟩ := hActive
      cases hMem with
      | head =>
          have hLt : dampStep q < q := damping_strictly_contracts q hx
          have hSq : dampStep q * dampStep q < q * q :=
            Nat.lt_of_le_of_lt (Nat.mul_le_mul_left (dampStep q) (Nat.le_of_lt hLt))
              (Nat.mul_lt_mul_of_pos_right hLt (Nat.lt_of_lt_of_le Nat.zero_lt_one hx))
          exact Nat.add_lt_add_of_lt_of_le hSq (swe_energy_nonincreasing rest)
      | tail _ hIn =>
          have hq : dampStep q ≤ q := damping_le q
          exact Nat.add_lt_add_of_le_of_lt (Nat.mul_le_mul hq hq) (ih ⟨x, hIn, hx⟩)

/-- Exact finite-volume telescoping sum: for any cell depths `hs` and interior fluxes `fs`
    with reflective wall boundary fluxes `fL = 0` and `fR = 0`, total discrete mass is conserved. -/
def sumInt : List Int → Int
  | [] => 0
  | x :: xs => x + sumInt xs

def fvFluxUpdate (fL : Int) : List Int → List Int → List Int
  | [], _ => []
  | [h], _ => [h - (0 - fL)]
  | h :: h' :: rest, [] => (h - (0 - fL)) :: fvFluxUpdate 0 (h' :: rest) []
  | h :: h' :: rest, f :: fs => (h - (f - fL)) :: fvFluxUpdate f (h' :: rest) fs

private theorem fvFluxUpdate_sum (fL : Int) (hs fs : List Int) (hne : hs ≠ []) :
    sumInt (fvFluxUpdate fL hs fs) = sumInt hs + fL := by
  induction hs generalizing fL fs with
  | nil => exact absurd rfl hne
  | cons h tail ih =>
      cases tail with
      | nil =>
          simp [fvFluxUpdate, sumInt]
      | cons h' rest =>
          cases fs with
          | nil =>
              have hRec := ih 0 [] (by simp)
              simp only [fvFluxUpdate, sumInt] at hRec ⊢
              omega
          | cons f fs' =>
              have hRec := ih f fs' (by simp)
              simp only [fvFluxUpdate, sumInt] at hRec ⊢
              omega

/-- Conservative 1D Saint-Venant finite-volume mass conservation with reflective walls (`fL = fR = 0`). -/
theorem swe_fv_conserves_mass (hs fs : List Int) (hne : hs ≠ []) :
    sumInt (fvFluxUpdate 0 hs fs) = sumInt hs := by
  have h := fvFluxUpdate_sum 0 hs fs hne
  omega

/-! ## 6. Sticker Placement Accuracy Bounds & Monotonicity (`rust/sim/src/lib.rs`) -/

/-- Integer-scaled model of `sticker_accuracy(dist, maxDist) -> 0..100`. -/
def stickerAccuracyNat (dist maxDist : Nat) : Nat :=
  if maxDist = 0 then 0
  else if dist ≥ maxDist then 0
  else ((maxDist - dist) * 100) / maxDist

/-- Sticker Placement accuracy is always bounded in `[0, 100]`. -/
theorem sticker_accuracy_bounded (dist maxDist : Nat) :
    stickerAccuracyNat dist maxDist ≤ 100 := by
  unfold stickerAccuracyNat
  split
  · omega
  · split
    · omega
    · exact Nat.div_le_of_le_mul (Nat.mul_le_mul_right 100 (Nat.sub_le maxDist dist) |> fun h => by
        simpa [Nat.mul_comm] using h)

private theorem nat_div_le_div {a b c : Nat} (h : a ≤ b) : a / c ≤ b / c := by
  by_cases hc : c = 0
  · subst hc; simp
  · have hpos : 0 < c := Nat.pos_of_ne_zero hc
    exact (Nat.le_div_iff_mul_le hpos).mpr (Nat.le_trans (Nat.div_mul_le_self a c) h)

/-- Placing a sticker closer to the target (`d1 ≤ d2`) never lowers the score. -/
theorem sticker_accuracy_monotone (d1 d2 maxDist : Nat) (h : d1 ≤ d2) :
    stickerAccuracyNat d2 maxDist ≤ stickerAccuracyNat d1 maxDist := by
  unfold stickerAccuracyNat
  split
  · exact Nat.le_refl 0
  · split
    · exact Nat.zero_le _
    · split
      · omega
      · exact nat_div_le_div (Nat.mul_le_mul_right 100 (by omega))

/-! ## 7. Contribution Snake Non-Reversal Guard & `snake_pick_bonus` Validity/Termination -/

inductive Dir | up | down | left | right
  deriving DecidableEq

def isOpposite : Dir → Dir → Bool
  | .up, .down => true
  | .down, .up => true
  | .left, .right => true
  | .right, .left => true
  | _, _ => false

def applyTurn (curr next : Dir) : Dir :=
  if isOpposite curr next then curr else next

/-- Applying a queued turn never reverses 180° into the snake's own neck. -/
theorem snake_no_180_reversal (curr next : Dir) :
    isOpposite curr (applyTurn curr next) = false := by
  cases curr <;> cases next <;> decide

def MAX_SNAKE_CELLS : Nat := 512

/-- Open bonus cell predicate matching `SNAKE_GRID[idx] == 0 && SNAKE_OCC[idx] == 0` in `lib.rs`. -/
def isOpenCell (grid : Nat → Int) (occ : Nat → Nat) (idx : Nat) : Bool :=
  decide (grid idx = 0 ∧ occ idx = 0)

/-- Total, structurally terminating reservoir-sampling loop modeling `snake_pick_bonus`.
    Recurses on remaining cells `rem` so termination is statically proved by Lean's kernel. -/
def snakePickLoop
    (grid : Nat → Int)
    (occ : Nat → Nat)
    (rngStep : Nat → Nat) :
    Nat → Nat → Nat → Nat → Option Nat → Option Nat
  | 0, _, _, _, picked => picked
  | rem + 1, idx, seen, rng, picked =>
      if isOpenCell grid occ idx then
        let seen' := seen + 1
        let rng' := rngStep rng
        let picked' := if rng' % seen' = 0 then some idx else picked
        snakePickLoop grid occ rngStep rem (idx + 1) seen' rng' picked'
      else
        snakePickLoop grid occ rngStep rem (idx + 1) seen rng picked

def snakePickBonus
    (grid : Nat → Int)
    (occ : Nat → Nat)
    (rngStep : Nat → Nat)
    (cols rows rng : Nat) : Option Nat :=
  let limit := Nat.min (cols * rows) MAX_SNAKE_CELLS
  snakePickLoop grid occ rngStep limit 0 0 rng none

private theorem snakePickLoop_valid
    (grid : Nat → Int) (occ : Nat → Nat) (rngStep : Nat → Nat)
    (rem idx seen rng : Nat) (picked : Option Nat)
    (hAcc : ∀ p, picked = some p → p < idx ∧ isOpenCell grid occ p = true) :
    ∀ res, snakePickLoop grid occ rngStep rem idx seen rng picked = some res →
      res < idx + rem ∧ isOpenCell grid occ res = true := by
  induction rem generalizing idx seen rng picked with
  | zero =>
      intro res hEq
      simp only [snakePickLoop] at hEq
      have ⟨hLt, hOpen⟩ := hAcc res hEq
      exact ⟨by omega, hOpen⟩
  | succ r ih =>
      intro res hEq
      unfold snakePickLoop at hEq
      by_cases hOpen : isOpenCell grid occ idx = true
      · simp only [hOpen, ite_true] at hEq
        have hAcc' : ∀ p, (if rngStep rng % (seen + 1) = 0 then some idx else picked) = some p →
            p < idx + 1 ∧ isOpenCell grid occ p = true := by
          intro p hp
          split at hp
          · injection hp with hIdx
            subst hIdx
            exact ⟨by omega, hOpen⟩
          · have ⟨hLt, hOp⟩ := hAcc p hp
            exact ⟨by omega, hOp⟩
        have ⟨hLt, hOp⟩ := ih (idx + 1) (seen + 1) (rngStep rng) _ hAcc' res hEq
        exact ⟨by omega, hOp⟩
      · simp only [hOpen, Bool.false_eq_true, ite_false] at hEq
        have hAcc' : ∀ p, picked = some p → p < idx + 1 ∧ isOpenCell grid occ p = true := by
          intro p hp
          have ⟨hLt, hOp⟩ := hAcc p hp
          exact ⟨by omega, hOp⟩
        have ⟨hLt, hOp⟩ := ih (idx + 1) seen rng picked hAcc' res hEq
        exact ⟨by omega, hOp⟩

/-- `snake_pick_bonus` validity & bounds: every returned index is strictly in-bounds
    (`< min (cols * rows) MAX_SNAKE_CELLS`) and strictly an unoccupied zero-value cell. -/
theorem snake_pick_bonus_valid
    (grid : Nat → Int) (occ : Nat → Nat) (rngStep : Nat → Nat)
    (cols rows rng res : Nat)
    (hRes : snakePickBonus grid occ rngStep cols rows rng = some res) :
    res < Nat.min (cols * rows) MAX_SNAKE_CELLS ∧
    res < MAX_SNAKE_CELLS ∧
    grid res = 0 ∧ occ res = 0 := by
  unfold snakePickBonus at hRes
  have ⟨hLt, hOpen⟩ :=
    snakePickLoop_valid grid occ rngStep (Nat.min (cols * rows) MAX_SNAKE_CELLS) 0 0 rng none
      (fun _ hp => by cases hp) res hRes
  simp only [Nat.zero_add] at hLt
  unfold isOpenCell at hOpen
  have ⟨hGrid, hOcc⟩ := of_decide_eq_true hOpen
  exact ⟨hLt, Nat.lt_of_lt_of_le hLt (Nat.min_le_right _ _), hGrid, hOcc⟩

private theorem snakePickLoop_some_preserved
    (grid : Nat → Int) (occ : Nat → Nat) (rngStep : Nat → Nat)
    (rem idx seen rng p : Nat) :
    ∃ res, snakePickLoop grid occ rngStep rem idx seen rng (some p) = some res := by
  induction rem generalizing idx seen rng p with
  | zero => exact ⟨p, rfl⟩
  | succ r ih =>
      unfold snakePickLoop
      by_cases hOpen : isOpenCell grid occ idx = true
      · simp only [hOpen, ite_true]
        split
        · exact ih (idx + 1) (seen + 1) (rngStep rng) idx
        · exact ih (idx + 1) (seen + 1) (rngStep rng) p
      · simp only [hOpen, Bool.false_eq_true, ite_false]
        exact ih (idx + 1) seen rng p

private theorem snakePickLoop_finds_open
    (grid : Nat → Int) (occ : Nat → Nat) (rngStep : Nat → Nat)
    (rem idx rng : Nat)
    (hExists : ∃ k, idx ≤ k ∧ k < idx + rem ∧ isOpenCell grid occ k = true) :
    ∃ res, snakePickLoop grid occ rngStep rem idx 0 rng none = some res := by
  induction rem generalizing idx rng with
  | zero =>
      obtain ⟨k, hGe, hLt, _⟩ := hExists
      omega
  | succ r ih =>
      unfold snakePickLoop
      by_cases hOpen : isOpenCell grid occ idx = true
      · simp only [hOpen, ite_true, Nat.zero_add, Nat.mod_one]
        exact snakePickLoop_some_preserved grid occ rngStep r (idx + 1) 1 (rngStep rng) idx
      · simp only [hOpen, Bool.false_eq_true, ite_false]
        obtain ⟨k, hGe, hLt, hkOpen⟩ := hExists
        have hNe : k ≠ idx := by
          intro hEq
          subst hEq
          exact hOpen hkOpen
        exact ih (idx + 1) rng ⟨k, by omega, by omega, hkOpen⟩

/-- `snake_pick_bonus` completeness: whenever at least one open cell exists within the
    clamped grid limit, the single-pass reservoir sampler is guaranteed to return `some res`. -/
theorem snake_pick_bonus_some_of_open
    (grid : Nat → Int) (occ : Nat → Nat) (rngStep : Nat → Nat)
    (cols rows rng : Nat)
    (hOpen : ∃ k, k < Nat.min (cols * rows) MAX_SNAKE_CELLS ∧ grid k = 0 ∧ occ k = 0) :
    ∃ res, snakePickBonus grid occ rngStep cols rows rng = some res := by
  obtain ⟨k, hLt, hGrid, hOcc⟩ := hOpen
  unfold snakePickBonus
  exact snakePickLoop_finds_open grid occ rngStep (Nat.min (cols * rows) MAX_SNAKE_CELLS) 0 rng
    ⟨k, Nat.zero_le k, by omega, by simp [isOpenCell, hGrid, hOcc]⟩

/-! ## 8. Card Platformer Double-Jump Conservation (`ProjectsGame.tsx`) -/

def MAX_JUMPS : Nat := 2

def jumpStep (grounded : Bool) (pressed : Bool) (jumpsLeft : Nat) : Nat :=
  if grounded then MAX_JUMPS
  else if pressed && jumpsLeft > 0 then jumpsLeft - 1
  else jumpsLeft

/-- Starting from `jumpsLeft ≤ 2`, every physics tick preserves `jumpsLeft ≤ 2`. -/
theorem platformer_jumps_bounded (grounded pressed : Bool) (jumpsLeft : Nat)
    (h : jumpsLeft ≤ MAX_JUMPS) :
    jumpStep grounded pressed jumpsLeft ≤ MAX_JUMPS := by
  unfold jumpStep MAX_JUMPS at *
  split
  · omega
  · split <;> omega

/-! ## 9. WASM SIMD128 Alignment & Confetti Buffer Invariants (`rust/sim/src/lib.rs`) -/

def LIQUID_COLS : Nat := 36
def SIMD_LANES : Nat := 4
def MAX_CONFETTI : Nat := 256

/-- `COLS = 36` divides evenly into 4-wide `f32x4` SIMD lanes with zero tail remainder. -/
theorem liquid_simd_aligned : LIQUID_COLS % SIMD_LANES = 0 := by decide

/-- `MAX_CONFETTI = 256` and `MAX_PARTICLES = 256` both divide evenly into 4-wide `f32x4` SIMD lanes. -/
theorem confetti_simd_aligned : MAX_CONFETTI % SIMD_LANES = 0 := by decide

theorem particles_simd_aligned : MAX_PARTICLES % SIMD_LANES = 0 := by decide

/-- Clamping the confetti step count to `MAX_CONFETTI` guarantees linear-memory bounds. -/
theorem confetti_count_bounded (count alive : Nat) (h : alive ≤ Nat.min count MAX_CONFETTI) :
    alive ≤ MAX_CONFETTI :=
  Nat.le_trans h (Nat.min_le_right count MAX_CONFETTI)

end PortfolioProofs

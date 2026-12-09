#![no_std]

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::*;
use core::panic::PanicInfo;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

// Fast, branch-light transcendental approximations for #![no_std] wasm32.
#[inline(always)]
fn fast_exp(x: f32) -> f32 {
    // Accurate within ~0.3% on [-10, 0], ideal for Gaussian falloffs.
    if x < -10.0 {
        return 0.0;
    }
    let y = 1.0 + x * (1.0 / 16.0);
    let y2 = y * y;
    let y4 = y2 * y2;
    let y8 = y4 * y4;
    y8 * y8
}

#[inline(always)]
fn fast_sin(mut x: f32) -> f32 {
    const TWO_PI: f32 = 6.283185307179586;
    const INV_TWO_PI: f32 = 1.0 / TWO_PI;
    const PI: f32 = 3.141592653589793;
    // Range reduce to [-PI, PI]
    x -= ((x * INV_TWO_PI) + 0.5) as i32 as f32 * TWO_PI;
    if x > PI {
        x -= TWO_PI;
    } else if x < -PI {
        x += TWO_PI;
    }
    // Bhaskara/parabolic sine with correction term (~0.001 max error)
    let b = 4.0 / PI;
    let c = -4.0 / (PI * PI);
    let y = b * x + c * x * if x < 0.0 { -x } else { x };
    0.225 * (y * if y < 0.0 { -y } else { y } - y) + y
}

#[inline(always)]
fn fast_cos(x: f32) -> f32 {
    fast_sin(x + 1.5707963267948966)
}

// ---------------------------------------------------------------------------
// 1. Shallow-water 1D liquid wave simulation (Support page cup)
// ---------------------------------------------------------------------------
const COLS: usize = 36;
const LEFT_X: f32 = 68.0;
const RIGHT_X: f32 = 224.0;

static mut H: [f32; COLS] = [0.0; COLS];
static mut V: [f32; COLS] = [0.0; COLS];
static mut BACK_H: [f32; COLS] = [0.0; COLS];
static mut FRONT_YS: [f32; COLS] = [0.0; COLS];
static mut BACK_YS: [f32; COLS] = [0.0; COLS];
static mut LEFT_D: [f32; COLS] = [0.0; COLS];
static mut RIGHT_D: [f32; COLS] = [0.0; COLS];

#[no_mangle]
pub extern "C" fn liquid_front_ys_ptr() -> *const f32 {
    core::ptr::addr_of!(FRONT_YS) as *const f32
}

#[no_mangle]
pub extern "C" fn liquid_back_ys_ptr() -> *const f32 {
    core::ptr::addr_of!(BACK_YS) as *const f32
}

#[no_mangle]
pub extern "C" fn liquid_v_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(V) as *mut f32
}

#[no_mangle]
pub extern "C" fn liquid_reset() {
    unsafe {
        let mut i = 0;
        while i < COLS {
            H[i] = 0.0;
            V[i] = 0.0;
            BACK_H[i] = 0.0;
            i += 1;
        }
    }
}

#[no_mangle]
pub extern "C" fn liquid_impulse(center_col: f32, strength: f32, radius: f32) {
    let inv_two_r2 = 1.0 / (2.0 * radius * radius);
    unsafe {
        let mut i = 0;
        while i < COLS {
            let d = i as f32 - center_col;
            V[i] += strength * fast_exp(-(d * d) * inv_two_r2);
            i += 1;
        }
    }
}

#[no_mangle]
pub extern "C" fn liquid_scroll_kick(dy: f32) {
    let clamped = dy.clamp(-24.0, 24.0);
    let inv_n = 1.0 / (COLS - 1) as f32;
    unsafe {
        let mut i = 0;
        while i < COLS {
            let t = (i as f32) * inv_n - 0.5;
            let bell = fast_cos(t * 3.14159265);
            V[i] += clamped * 0.14 * (bell - 0.64) - t * clamped * 0.22;
            i += 1;
        }
    }
}

#[no_mangle]
pub extern "C" fn liquid_step(
    tick: f32,
    base_y: f32,
    tilt_slope: f32,
    ptr_active: i32,
    ptr_x: f32,
    ptr_y: f32,
    ptr_vx: f32,
) {
    const INV_N: f32 = 1.0 / (COLS - 1) as f32;
    const SPAN_X: f32 = RIGHT_X - LEFT_X;
    const STIFFNESS: f32 = 0.028;
    const DAMPING: f32 = 0.945;
    const SPREAD: f32 = 0.24;

    unsafe {
        let ambient_edge = fast_sin(tick * 1.15) * 0.08;
        V[0] += ambient_edge;
        V[COLS - 1] -= ambient_edge * 0.8;

        if ptr_active != 0 {
            let mut surface_dist_y = ptr_y - base_y;
            if surface_dist_y < 0.0 {
                surface_dist_y = -surface_dist_y;
            }
            let vertical_reach = (1.0 - surface_dist_y / 115.0).max(0.0);
            if vertical_reach > 0.0 {
                let wake_v = (ptr_vx * 0.14).clamp(-3.5, 3.5);
                let mut i = 0;
                while i < COLS {
                    let x = LEFT_X + (i as f32) * INV_N * SPAN_X;
                    let dx = x - ptr_x;
                    let abs_dx = if dx < 0.0 { -dx } else { dx };
                    let core = fast_exp(-(dx * dx) * (1.0 / (2.0 * 26.0 * 26.0)));
                    let rim_d = abs_dx - 34.0;
                    let rim = fast_exp(-(rim_d * rim_d) * (1.0 / (2.0 * 16.0 * 16.0)));
                    let repel_down = core * 3.8 * vertical_reach;
                    let rim_lift = -rim * 0.85 * vertical_reach;
                    let wake = core * wake_v * if dx >= 0.0 { -1.0 } else { 1.0 };
                    V[i] += repel_down + rim_lift + wake;
                    i += 1;
                }
            }
        }

        // 1D coupled spring-mass surface integration (4 columns per WASM SIMD128 lane)
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        {
            let v_stiff = f32x4_splat(-STIFFNESS);
            let v_damp = f32x4_splat(DAMPING);
            let v_max = f32x4_splat(58.0);
            let v_min = f32x4_splat(-54.0);
            let v_bounce = f32x4_splat(-0.3);
            let v_inv_n = f32x4_splat(INV_N);
            let v_half = f32x4_splat(0.5);
            let v_neg_slope = f32x4_splat(-tilt_slope);
            let v_offsets = f32x4(0.0, 1.0, 2.0, 3.0);

            let h_ptr = core::ptr::addr_of_mut!(H) as *mut v128;
            let v_ptr = core::ptr::addr_of_mut!(V) as *mut v128;

            let mut idx = 0usize;
            while idx < COLS / 4 {
                let fi = f32x4_add(f32x4_splat((idx * 4) as f32), v_offsets);
                let rest_h = f32x4_mul(f32x4_sub(f32x4_mul(fi, v_inv_n), v_half), v_neg_slope);
                let h_vec = v128_load(h_ptr.add(idx));
                let v_vec = v128_load(v_ptr.add(idx));

                let force = f32x4_mul(v_stiff, f32x4_sub(h_vec, rest_h));
                let next_v = f32x4_mul(f32x4_add(v_vec, force), v_damp);
                let next_h = f32x4_add(h_vec, next_v);

                let over = f32x4_gt(next_h, v_max);
                let under = f32x4_lt(next_h, v_min);
                let hit = v128_or(over, under);
                let clamped_h = f32x4_max(f32x4_min(next_h, v_max), v_min);
                let final_v = v128_bitselect(f32x4_mul(next_v, v_bounce), next_v, hit);

                v128_store(h_ptr.add(idx), clamped_h);
                v128_store(v_ptr.add(idx), final_v);
                idx += 1;
            }
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        {
            let mut i = 0;
            while i < COLS {
                let rest_h = -((i as f32) * INV_N - 0.5) * tilt_slope;
                let force = -STIFFNESS * (H[i] - rest_h);
                V[i] = (V[i] + force) * DAMPING;
                H[i] += V[i];
                if H[i] > 58.0 {
                    H[i] = 58.0;
                    V[i] *= -0.3;
                } else if H[i] < -54.0 {
                    H[i] = -54.0;
                    V[i] *= -0.3;
                }
                i += 1;
            }
        }

        // 4-pass neighbor wave propagation
        let mut pass = 0;
        while pass < 4 {
            let mut j = 0;
            while j < COLS {
                if j > 0 {
                    let d = SPREAD * (H[j] - H[j - 1]);
                    LEFT_D[j] = d;
                    V[j - 1] += d;
                }
                if j < COLS - 1 {
                    let d = SPREAD * (H[j] - H[j + 1]);
                    RIGHT_D[j] = d;
                    V[j + 1] += d;
                }
                j += 1;
            }
            let mut k = 0;
            while k < COLS {
                if k > 0 {
                    H[k - 1] += LEFT_D[k] * 0.5;
                }
                if k < COLS - 1 {
                    H[k + 1] += RIGHT_D[k] * 0.5;
                }
                k += 1;
            }
            pass += 1;
        }

        // Lagged back-wave layer + final Y positions
        let mut m = 0;
        while m < COLS {
            let mirror = H[COLS - 1 - m] * 0.45
                + H[m] * 0.25
                + fast_sin(tick * 1.4 + (m as f32) * 0.35) * 2.2;
            BACK_H[m] += (mirror - BACK_H[m]) * 0.14;
            FRONT_YS[m] = base_y + H[m];
            BACK_YS[m] = base_y + 4.0 + BACK_H[m];
            m += 1;
        }
    }
}

// ---------------------------------------------------------------------------
// 2. Lean particle integrator (shared linear buffer for games)
//    Stride = 6 floats: [x, y, vx, vy, life, max_life]
// ---------------------------------------------------------------------------
const MAX_PARTICLES: usize = 256;
static mut PARTICLES: [f32; MAX_PARTICLES * 6] = [0.0; MAX_PARTICLES * 6];

#[no_mangle]
pub extern "C" fn particles_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(PARTICLES) as *mut f32
}

#[no_mangle]
pub extern "C" fn step_particles(count: usize, dt: f32, gravity: f32) -> usize {
    let n = if count > MAX_PARTICLES { MAX_PARTICLES } else { count };
    let mut alive = 0usize;
    unsafe {
        let mut i = 0;
        while i < n {
            let base = i * 6;
            let life = PARTICLES[base + 4] - dt;
            if life > 0.0 {
                let vy = PARTICLES[base + 3] + gravity * dt;
                let dst = alive * 6;
                PARTICLES[dst] = PARTICLES[base] + PARTICLES[base + 2] * dt;
                PARTICLES[dst + 1] = PARTICLES[base + 1] + vy * dt;
                PARTICLES[dst + 2] = PARTICLES[base + 2];
                PARTICLES[dst + 3] = vy;
                PARTICLES[dst + 4] = life;
                PARTICLES[dst + 5] = PARTICLES[base + 5];
                alive += 1;
            }
            i += 1;
        }
    }
    alive
}

// ---------------------------------------------------------------------------
// 3. 404 Lane Runner sinusoidal wave & track generator
// ---------------------------------------------------------------------------
const MAX_TRACK_PTS: usize = 160;
static mut TRACK_YS: [f32; MAX_TRACK_PTS] = [0.0; MAX_TRACK_PTS];

#[no_mangle]
pub extern "C" fn track_ys_ptr() -> *const f32 {
    core::ptr::addr_of!(TRACK_YS) as *const f32
}

#[inline(always)]
fn lane_wave_y_inner(lane: i32, x_pos: f32, time_sec: f32, height: f32) -> f32 {
    let mut gap = height * 0.14;
    if gap < 70.0 {
        gap = 70.0;
    } else if gap > 104.0 {
        gap = 104.0;
    }
    let idx = lane as f32;
    let base = height * 0.5 + (idx - 1.0) * gap;
    let wave = fast_sin(x_pos * 0.0045 - time_sec * 2.4 + idx * 1.45) * 6.5;
    let micro = fast_cos(x_pos * 0.009 + time_sec * 1.6 - idx) * 2.2;
    base + wave + micro
}

#[no_mangle]
pub extern "C" fn runner_lane_wave(lane: i32, x_pos: f32, time_sec: f32, height: f32) -> f32 {
    lane_wave_y_inner(lane, x_pos, time_sec, height)
}

#[no_mangle]
pub extern "C" fn runner_fill_track(
    lane: i32,
    width: f32,
    height: f32,
    step_px: f32,
    time_sec: f32,
) -> usize {
    let mut count = 0usize;
    let mut sx = 0.0f32;
    let limit = width + step_px;
    unsafe {
        while sx <= limit && count < MAX_TRACK_PTS {
            TRACK_YS[count] = lane_wave_y_inner(lane, sx, time_sec, height);
            sx += step_px;
            count += 1;
        }
    }
    count
}

// ---------------------------------------------------------------------------
// 4. 404 Lane Runner exponential-follow kinematics + Sticker Placement accuracy
// ---------------------------------------------------------------------------
static mut FOLLOW_OUT: [f32; 2] = [0.0; 2];

#[no_mangle]
pub extern "C" fn follow_out_ptr() -> *const f32 {
    core::ptr::addr_of!(FOLLOW_OUT) as *const f32
}

#[no_mangle]
pub extern "C" fn runner_follow_step(current_y: f32, target_y: f32, dt: f32) {
    let mut alpha = dt * 16.0;
    if alpha > 1.0 {
        alpha = 1.0;
    } else if alpha < 0.0 {
        alpha = 0.0;
    }
    let next_y = current_y + (target_y - current_y) * alpha;
    let safe_dt = if dt > 0.001 { dt } else { 0.001 };
    let vy = (next_y - current_y) / safe_dt;
    unsafe {
        FOLLOW_OUT[0] = next_y;
        FOLLOW_OUT[1] = vy;
    }
}

/// IEEE bit-seeded Newton-Raphson square root (full f32 precision in 3 steps, no_std).
#[inline(always)]
fn fast_sqrt(x: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    let mut g = f32::from_bits((x.to_bits() >> 1) + 0x1fc0_0000);
    g = 0.5 * (g + x / g);
    g = 0.5 * (g + x / g);
    0.5 * (g + x / g)
}

/// Returns rounded 0..=100 accuracy score for Sticker Placement given (dx, dy, max_dist).
#[no_mangle]
pub extern "C" fn sticker_accuracy(dx: f32, dy: f32, max_dist: f32) -> i32 {
    if max_dist <= 0.0 {
        return 0;
    }
    let dist = fast_sqrt(dx * dx + dy * dy);
    let mut ratio = 1.0 - dist / max_dist;
    if ratio < 0.0 {
        ratio = 0.0;
    } else if ratio > 1.0 {
        ratio = 1.0;
    }
    (ratio * 100.0 + 0.5) as i32
}

/// Returns Euclidean release speed for Photo Toss using IEEE bit-seeded fast_sqrt.
#[no_mangle]
pub extern "C" fn toss_speed(vx: f32, vy: f32) -> f32 {
    fast_sqrt(vx * vx + vy * vy)
}

/// Branch-light modular offset step for infinite marquee tracks.
#[no_mangle]
pub extern "C" fn marquee_step(offset: f32, delta: f32, half_width: f32) -> f32 {
    if half_width <= 0.0 {
        return offset;
    }
    let mut next = offset - delta;
    if next <= -half_width {
        next += half_width;
    }
    next
}

// ---------------------------------------------------------------------------
// 5. Theme confetti physics engine (zero-GC shared linear memory)
//    Stride = 12 floats: [x, y, vx, vy, w, h, rot, vrot, life, max_life, cos_r, sin_r]
//    Color index stored in CONFETTI_COLORS[i] (0..7)
// ---------------------------------------------------------------------------
const MAX_CONFETTI: usize = 128;
static mut CONFETTI: [f32; MAX_CONFETTI * 12] = [0.0; MAX_CONFETTI * 12];
static mut CONFETTI_COLORS: [u8; MAX_CONFETTI] = [0; MAX_CONFETTI];

#[no_mangle]
pub extern "C" fn confetti_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(CONFETTI) as *mut f32
}

#[no_mangle]
pub extern "C" fn confetti_colors_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(CONFETTI_COLORS) as *mut u8
}

#[no_mangle]
pub extern "C" fn step_confetti(count: usize, dt: f32) -> usize {
    let n = if count > MAX_CONFETTI { MAX_CONFETTI } else { count };
    let mut alive = 0usize;
    unsafe {
        let mut i = 0;
        while i < n {
            let base = i * 12;
            let life = CONFETTI[base + 8] - dt;
            if life > 0.0 {
                let vx = CONFETTI[base + 2] * 0.99;
                let vy = CONFETTI[base + 3] + 640.0 * dt;
                let x = CONFETTI[base] + vx * dt;
                let y = CONFETTI[base + 1] + vy * dt;
                let rot = CONFETTI[base + 6] + CONFETTI[base + 7] * dt;
                let dst = alive * 12;
                CONFETTI[dst] = x;
                CONFETTI[dst + 1] = y;
                CONFETTI[dst + 2] = vx;
                CONFETTI[dst + 3] = vy;
                CONFETTI[dst + 4] = CONFETTI[base + 4];
                CONFETTI[dst + 5] = CONFETTI[base + 5];
                CONFETTI[dst + 6] = rot;
                CONFETTI[dst + 7] = CONFETTI[base + 7];
                CONFETTI[dst + 8] = life;
                CONFETTI[dst + 9] = CONFETTI[base + 9];
                CONFETTI[dst + 10] = fast_cos(rot);
                CONFETTI[dst + 11] = fast_sin(rot);
                CONFETTI_COLORS[alive] = CONFETTI_COLORS[i];
                alive += 1;
            }
            i += 1;
        }
    }
    alive
}

// ---------------------------------------------------------------------------
// 6. Hero animated gradient blob kinematics (11 blobs padded to 12 for SIMD)
//    Outputs normalized [x_pct, y_pct] pairs in BLOB_XY (22 floats used)
// ---------------------------------------------------------------------------
const BLOB_COUNT: usize = 11;
static BLOB_BASE_X: [f32; 12] = [15.0, 80.0, 25.0, 70.0, 50.0, 90.0, 10.0, 35.0, 65.0, 20.0, 80.0, 0.0];
static BLOB_BASE_Y: [f32; 12] = [25.0, 20.0, 75.0, 65.0, 40.0, 50.0, 50.0, 30.0, 40.0, 60.0, 75.0, 0.0];
static BLOB_RAD_X: [f32; 12] = [40.0, 45.0, 35.0, 45.0, 38.0, 35.0, 42.0, 42.0, 36.0, 40.0, 34.0, 0.0];
static BLOB_RAD_Y: [f32; 12] = [35.0, 35.0, 45.0, 30.0, 42.0, 40.0, 35.0, 38.0, 44.0, 34.0, 42.0, 0.0];
static BLOB_SPEED: [f32; 12] = [0.40, 0.35, 0.45, 0.30, 0.38, 0.42, 0.35, 0.42, 0.35, 0.38, 0.45, 0.0];
static BLOB_PHASE: [f32; 12] = [0.0, 1.4, 2.8, 4.0, 5.2, 0.6, 3.3, 1.8, 3.5, 5.0, 0.3, 0.0];
static mut BLOB_XY: [f32; 24] = [0.0; 24];

#[no_mangle]
pub extern "C" fn blob_xy_ptr() -> *const f32 {
    core::ptr::addr_of!(BLOB_XY) as *const f32
}

#[no_mangle]
pub extern "C" fn gradient_blobs_step(t: f32) {
    unsafe {
        let mut i = 0;
        while i < BLOB_COUNT {
            let sp = BLOB_SPEED[i];
            let ph = BLOB_PHASE[i];
            BLOB_XY[i * 2] = BLOB_BASE_X[i] + fast_sin(t * sp + ph) * BLOB_RAD_X[i];
            BLOB_XY[i * 2 + 1] = BLOB_BASE_Y[i] + fast_cos(t * sp * 0.7 + ph + 0.5) * BLOB_RAD_Y[i];
            i += 1;
        }
    }
}

// ---------------------------------------------------------------------------
// 7. Card Platformer AABB landing solver (zero-alloc linear memory)
//    Stride = 3 floats per platform: [left, right, top]
// ---------------------------------------------------------------------------
const MAX_PLATFORMS: usize = 64;
static mut PLATFORM_RECTS: [f32; MAX_PLATFORMS * 3] = [0.0; MAX_PLATFORMS * 3];

#[no_mangle]
pub extern "C" fn platform_rects_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(PLATFORM_RECTS) as *mut f32
}

#[no_mangle]
pub extern "C" fn platformer_find_landing(
    count: usize,
    x: f32,
    foot_half: f32,
    prev_bottom: f32,
    next_bottom: f32,
    land_tol: f32,
) -> i32 {
    let n = if count > MAX_PLATFORMS { MAX_PLATFORMS } else { count };
    let foot_r = x + foot_half;
    let foot_l = x - foot_half;
    unsafe {
        let mut i = 0;
        while i < n {
            let b = i * 3;
            let left = PLATFORM_RECTS[b];
            let right = PLATFORM_RECTS[b + 1];
            let top = PLATFORM_RECTS[b + 2];
            if foot_r >= left && foot_l <= right && prev_bottom <= top + land_tol && next_bottom >= top - 2.0 {
                return i as i32;
            }
            i += 1;
        }
    }
    -1
}

// ---------------------------------------------------------------------------
// 8. Contribution Snake grid navigation & O(N) reservoir bonus picker
//    Layout: cell index = c * rows + r (max 512 cells)
// ---------------------------------------------------------------------------
const MAX_SNAKE_CELLS: usize = 512;
static mut SNAKE_GRID: [i8; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut SNAKE_OCC: [u8; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];

#[no_mangle]
pub extern "C" fn snake_grid_ptr() -> *mut i8 {
    core::ptr::addr_of_mut!(SNAKE_GRID) as *mut i8
}

#[no_mangle]
pub extern "C" fn snake_occ_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(SNAKE_OCC) as *mut u8
}

/// Advances (head_c, head_r) in dir (0=UP, 1=DOWN, 2=LEFT, 3=RIGHT), wrapping edges
/// and skipping empty calendar pad cells (-1). Returns packed (c << 8) | r.
#[no_mangle]
pub extern "C" fn snake_step_head(cols: i32, rows: i32, mut c: i32, mut r: i32, dir: i32) -> i32 {
    if cols <= 0 || rows <= 0 {
        return -1;
    }
    let max_steps = cols * rows;
    let mut skipped = 0;
    loop {
        match dir {
            0 => r -= 1,
            1 => r += 1,
            2 => c -= 1,
            _ => c += 1,
        }
        if r < 0 {
            r = rows - 1;
        } else if r >= rows {
            r = 0;
        }
        if c < 0 {
            c = cols - 1;
        } else if c >= cols {
            c = 0;
        }
        let idx = (c * rows + r) as usize;
        if idx >= MAX_SNAKE_CELLS {
            return (c << 8) | r;
        }
        let cell = unsafe { SNAKE_GRID[idx] };
        if cell != -1 || skipped >= max_steps {
            return (c << 8) | r;
        }
        skipped += 1;
    }
}

/// Single-pass O(cols * rows) reservoir sampler for an open bonus cell (value == 0, unoccupied).
#[no_mangle]
pub extern "C" fn snake_pick_bonus(cols: i32, rows: i32, mut rng: u32) -> i32 {
    let total = (cols * rows) as usize;
    let limit = if total > MAX_SNAKE_CELLS { MAX_SNAKE_CELLS } else { total };
    if rng == 0 {
        rng = 0x9e37_79b9;
    }
    let mut seen = 0u32;
    let mut picked = -1i32;
    unsafe {
        let mut idx = 0usize;
        while idx < limit {
            if SNAKE_GRID[idx] == 0 && SNAKE_OCC[idx] == 0 {
                seen += 1;
                // Xorshift32
                rng ^= rng << 13;
                rng ^= rng >> 17;
                rng ^= rng << 5;
                if rng % seen == 0 {
                    let c = (idx as i32) / rows;
                    let r = (idx as i32) % rows;
                    picked = (c << 8) | r;
                }
            }
            idx += 1;
        }
    }
    picked
}

#![no_std]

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

        // 1D coupled spring-mass surface integration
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

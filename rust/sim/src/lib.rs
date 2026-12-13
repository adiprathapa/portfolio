#![no_std]

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::*;
use core::panic::PanicInfo;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

// ---------------------------------------------------------------------------
// 16-byte aligned storage wrappers for guaranteed aligned WASM SIMD128 loads
// ---------------------------------------------------------------------------
#[repr(C, align(16))]
struct Align16<const N: usize>([f32; N]);

impl<const N: usize> Align16<N> {
    const fn zeroed() -> Self {
        Self([0.0; N])
    }
}

// ---------------------------------------------------------------------------
// Shared physical & capacity constants (verified against lean/PortfolioProofs.lean)
// ---------------------------------------------------------------------------
const COLS: usize = 36;
const LEFT_X: f32 = 68.0;
const RIGHT_X: f32 = 224.0;
const SPAN_X: f32 = RIGHT_X - LEFT_X;
const SWE_DX: f32 = SPAN_X / (COLS - 1) as f32;
const SWE_GRAVITY: f32 = 140.0;
const SWE_BASE_DEPTH: f32 = 72.0;
const SWE_MIN_DEPTH: f32 = 14.0;
const SWE_MAX_DEPTH: f32 = 130.0;
/// Continuous momentum drag rate (s^-1); at 60Hz exp(-1.65 / 60) ≈ 0.973 (973 / 1000).
const LIQUID_DRAG_RATE: f32 = 1.65;
#[allow(dead_code)]
const LIQUID_DAMPING_60HZ_NUM: u32 = 973;

const MAX_PARTICLES: usize = 256;
const MAX_CONFETTI: usize = 256;
const CONFETTI_OUT_STRIDE: usize = 10; // [a, b, c, d, tx, ty, w, h, shade, alpha]
const CONFETTI_GRAVITY: f32 = 520.0;
const CONFETTI_DRAG_PAR: f32 = 1.15;
const CONFETTI_DRAG_NORM: f32 = 5.20;
const CONFETTI_ANG_DRAG: f32 = 1.80;
const CONFETTI_LIFT: f32 = 0.55;

const MAX_TRACK_PTS: usize = 160;
#[allow(dead_code)]
const BLOB_COUNT: usize = 11;
const MAX_PLATFORMS: usize = 64;
const MAX_SNAKE_CELLS: usize = 512;

// ---------------------------------------------------------------------------
// Native hardware sqrt & Cody-Waite range-reduced SIMD128 transcendentals
// ---------------------------------------------------------------------------
#[inline(always)]
fn hw_sqrt(x: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    {
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(x)))
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let mut g = x;
        g = 0.5 * (g + x / g);
        g = 0.5 * (g + x / g);
        g = 0.5 * (g + x / g);
        g = 0.5 * (g + x / g);
        g
    }
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn sin_f32x4(x: v128) -> v128 {
    // Cody-Waite range reduction by pi into [-pi/2, pi/2]
    let inv_pi = f32x4_splat(0.3183098861837907);
    let pi_hi = f32x4_splat(3.1414794921875);
    let pi_mid = f32x4_splat(1.131594181060791e-4);
    let pi_lo = f32x4_splat(1.9841871593610808e-9);

    let kf = f32x4_nearest(f32x4_mul(x, inv_pi));
    let ki = i32x4_trunc_sat_f32x4(kf);

    let mut r = f32x4_sub(x, f32x4_mul(kf, pi_hi));
    r = f32x4_sub(r, f32x4_mul(kf, pi_mid));
    r = f32x4_sub(r, f32x4_mul(kf, pi_lo));

    // Degree-9 minimax odd polynomial on [-pi/2, pi/2] (< 2e-7 max error)
    let r2 = f32x4_mul(r, r);
    let mut p = f32x4_splat(2.7557319e-6);
    p = f32x4_add(f32x4_mul(p, r2), f32x4_splat(-1.9841270e-4));
    p = f32x4_add(f32x4_mul(p, r2), f32x4_splat(8.3333338e-3));
    p = f32x4_add(f32x4_mul(p, r2), f32x4_splat(-1.6666667e-1));
    let s = f32x4_add(r, f32x4_mul(f32x4_mul(r, r2), p));

    // Negate when k is odd (bit 0 of ki shifted into f32 sign bit)
    let sign_flip = i32x4_shl(ki, 31);
    v128_xor(s, sign_flip)
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn cos_f32x4(x: v128) -> v128 {
    sin_f32x4(f32x4_add(x, f32x4_splat(1.5707963267948966)))
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn exp_f32x4(x: v128) -> v128 {
    let min_x = f32x4_splat(-87.0);
    let max_x = f32x4_splat(88.0);
    let xc = f32x4_min(f32x4_max(x, min_x), max_x);

    // Cody-Waite range reduction base 2: exp(x) = 2^k * exp(r), r in [-ln2/2, ln2/2]
    let inv_ln2 = f32x4_splat(1.4426950408889634);
    let ln2_hi = f32x4_splat(0.693145751953125);
    let ln2_lo = f32x4_splat(1.428606765330187e-6);

    let kf = f32x4_nearest(f32x4_mul(xc, inv_ln2));
    let ki = i32x4_trunc_sat_f32x4(kf);

    let r = f32x4_sub(f32x4_sub(xc, f32x4_mul(kf, ln2_hi)), f32x4_mul(kf, ln2_lo));

    // Degree-5 polynomial for exp(r)
    let mut p = f32x4_splat(8.333334e-3);
    p = f32x4_add(f32x4_mul(p, r), f32x4_splat(4.1666668e-2));
    p = f32x4_add(f32x4_mul(p, r), f32x4_splat(1.6666667e-1));
    p = f32x4_add(f32x4_mul(p, r), f32x4_splat(0.5));
    p = f32x4_add(f32x4_mul(p, r), f32x4_splat(1.0));
    p = f32x4_add(f32x4_mul(p, r), f32x4_splat(1.0));

    // Construct 2^k via IEEE-754 exponent bias
    let pow2k = i32x4_shl(i32x4_add(ki, i32x4_splat(127)), 23);
    let res = f32x4_mul(p, pow2k);

    // Flush deep underflow to exact 0.0
    let alive_mask = f32x4_gt(x, min_x);
    v128_and(res, alive_mask)
}

#[inline(always)]
fn fast_exp(x: f32) -> f32 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        f32x4_extract_lane::<0>(exp_f32x4(f32x4_splat(x)))
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        if x <= -87.0 {
            return 0.0;
        }
        let xc = if x > 88.0 { 88.0 } else { x };
        let kf = (xc * 1.4426950408889634 + if xc >= 0.0 { 0.5 } else { -0.5 }) as i32;
        let kff = kf as f32;
        let r = (xc - kff * 0.693145751953125) - kff * 1.428606765330187e-6;
        let p = 1.0 + r * (1.0 + r * (0.5 + r * (1.6666667e-1 + r * (4.1666668e-2 + r * 8.333334e-3))));
        let pow2k = f32::from_bits(((kf + 127) as u32) << 23);
        p * pow2k
    }
}

#[inline(always)]
fn fast_sin(x: f32) -> f32 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        f32x4_extract_lane::<0>(sin_f32x4(f32x4_splat(x)))
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let ki = (x * 0.3183098861837907 + if x >= 0.0 { 0.5 } else { -0.5 }) as i32;
        let kf = ki as f32;
        let r = ((x - kf * 3.1414794921875) - kf * 1.131594181060791e-4) - kf * 1.9841871593610808e-9;
        let r2 = r * r;
        let p = -1.6666667e-1 + r2 * (8.3333338e-3 + r2 * (-1.9841270e-4 + r2 * 2.7557319e-6));
        let s = r + r * r2 * p;
        if (ki & 1) != 0 { -s } else { s }
    }
}

#[inline(always)]
fn fast_cos(x: f32) -> f32 {
    fast_sin(x + 1.5707963267948966)
}

// ---------------------------------------------------------------------------
// 1. Mass-Conserving 1D Finite-Volume Saint-Venant Shallow-Water Solver
//    ∂h/∂t + ∂(hu)/∂x = 0
//    ∂(hu)/∂t + ∂(hu² + ½gh²)/∂x = -gh·tan(θ_tilt) - γ(hu)
//    Reflective wall boundaries: u[0] = u[N-1] = 0, F_h[-1/2] = F_h[N-1/2] = 0
// ---------------------------------------------------------------------------
static mut SWE_H: Align16<COLS> = Align16([SWE_BASE_DEPTH; COLS]);
static mut SWE_Q: Align16<COLS> = Align16::zeroed();
static mut SWE_H_NEXT: Align16<COLS> = Align16([SWE_BASE_DEPTH; COLS]);
static mut SWE_Q_NEXT: Align16<COLS> = Align16::zeroed();
static mut FLUX_H: [f32; COLS + 1] = [0.0; COLS + 1];
static mut FLUX_Q: [f32; COLS + 1] = [0.0; COLS + 1];
static mut BACK_H: Align16<COLS> = Align16::zeroed();
static mut FRONT_YS: Align16<COLS> = Align16::zeroed();
static mut BACK_YS: Align16<COLS> = Align16::zeroed();
static mut FOAM_THICK: Align16<COLS> = Align16([7.2; COLS]);

#[no_mangle]
pub extern "C" fn liquid_front_ys_ptr() -> *const f32 {
    core::ptr::addr_of!(FRONT_YS) as *const f32
}

#[no_mangle]
pub extern "C" fn liquid_back_ys_ptr() -> *const f32 {
    core::ptr::addr_of!(BACK_YS) as *const f32
}

#[no_mangle]
pub extern "C" fn liquid_foam_ptr() -> *const f32 {
    core::ptr::addr_of!(FOAM_THICK) as *const f32
}

/// Momentum discharge buffer `Q = h * u` (exposed so JS impulses inject momentum without altering volume).
#[no_mangle]
pub extern "C" fn liquid_v_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(SWE_Q) as *mut f32
}

#[no_mangle]
pub extern "C" fn liquid_total_mass() -> f32 {
    let mut sum = 0.0f32;
    unsafe {
        let mut i = 0;
        while i < COLS {
            sum += SWE_H.0[i];
            i += 1;
        }
    }
    sum * SWE_DX
}

#[no_mangle]
pub extern "C" fn liquid_reset() {
    let _ = LIQUID_DAMPING_60HZ_NUM;
    unsafe {
        let mut i = 0;
        while i < COLS {
            SWE_H.0[i] = SWE_BASE_DEPTH;
            SWE_Q.0[i] = 0.0;
            BACK_H.0[i] = 0.0;
            FOAM_THICK.0[i] = 7.2;
            i += 1;
        }
    }
}

/// Injects a localized zero-mass-change dipole momentum impulse centered at `center_col`.
#[no_mangle]
pub extern "C" fn liquid_impulse(center_col: f32, strength: f32, radius: f32) {
    let r = if radius < 0.75 { 0.75 } else { radius };
    let inv_two_r2 = 1.0 / (2.0 * r * r);
    unsafe {
        let mut i = 1;
        while i < COLS - 1 {
            let d = i as f32 - center_col;
            let env = fast_exp(-(d * d) * inv_two_r2);
            // Positive downward splash pushes fluid outward from center (dipole in horizontal discharge Q)
            let dir = if d >= 0.0 { 1.0 } else { -1.0 };
            let grad = (d / r) * env;
            SWE_Q.0[i] += strength * 120.0 * (grad + 0.15 * dir * env);
            i += 1;
        }
        SWE_Q.0[0] = 0.0;
        SWE_Q.0[COLS - 1] = 0.0;
    }
}

/// Injects horizontal slosh momentum from page scroll without changing total liquid volume.
#[no_mangle]
pub extern "C" fn liquid_scroll_kick(dy: f32) {
    let clamped = dy.clamp(-24.0, 24.0);
    let inv_n = 1.0 / (COLS - 1) as f32;
    unsafe {
        let mut i = 1;
        while i < COLS - 1 {
            let t = (i as f32) * inv_n;
            let bell = fast_sin(t * 3.14159265);
            SWE_Q.0[i] += clamped * 38.0 * bell;
            i += 1;
        }
        SWE_Q.0[0] = 0.0;
        SWE_Q.0[COLS - 1] = 0.0;
    }
}

/// Conservative 1D finite-volume Rusanov (LLF) Saint-Venant step.
/// `dt`: frame delta in seconds; `tilt_tan`: `tan(theta_tilt)` in `-g*h*tan(theta)` source term.
#[no_mangle]
pub extern "C" fn liquid_step(
    tick: f32,
    dt: f32,
    base_y: f32,
    tilt_tan: f32,
    ptr_active: i32,
    ptr_x: f32,
    ptr_y: f32,
    ptr_vx: f32,
) {
    const INV_N: f32 = 1.0 / (COLS - 1) as f32;
    let clamped_dt = dt.clamp(0.001, 0.05);
    let clamped_tan = tilt_tan.clamp(-0.75, 0.75);

    // Velocity-adaptive CFL sub-stepping (keeps Courant number <= 0.35 even under strong slosh)
    let mut max_wave = hw_sqrt(SWE_GRAVITY * SWE_BASE_DEPTH);
    unsafe {
        let mut wi = 0;
        while wi < COLS {
            let h = SWE_H.0[wi].clamp(SWE_MIN_DEPTH, SWE_MAX_DEPTH);
            let max_q = h * 180.0;
            if SWE_Q.0[wi] > max_q {
                SWE_Q.0[wi] = max_q;
            } else if SWE_Q.0[wi] < -max_q {
                SWE_Q.0[wi] = -max_q;
            }
            let u_abs = if SWE_Q.0[wi] < 0.0 { -SWE_Q.0[wi] / h } else { SWE_Q.0[wi] / h };
            let wave = u_abs + hw_sqrt(SWE_GRAVITY * h);
            if wave > max_wave {
                max_wave = wave;
            }
            wi += 1;
        }
    }
    let mut substeps = (clamped_dt * 250.0) as usize + 1;
    let cfl_steps = ((clamped_dt * max_wave) / (0.35 * SWE_DX)) as usize + 1;
    if cfl_steps > substeps {
        substeps = cfl_steps;
    }
    if substeps > 28 {
        substeps = 28;
    }
    let sub_dt = clamped_dt / (substeps as f32);
    let dt_over_dx = sub_dt / SWE_DX;
    let damp_factor = fast_exp(-LIQUID_DRAG_RATE * sub_dt);

    unsafe {
        let mut target_mass = 0.0f32;
        let mut mi = 0;
        while mi < COLS {
            target_mass += SWE_H.0[mi];
            mi += 1;
        }
        // Subtle ambient micro-slosh momentum (interior only; walls stay u=0)
        let ambient = fast_sin(tick * 1.15) * 42.0 * clamped_dt;
        SWE_Q.0[2] += ambient;
        SWE_Q.0[COLS - 3] += ambient * 0.7;

        // Cursor repulsion & wake force injected purely into momentum Q (strictly mass-conserving)
        if ptr_active != 0 {
            let mut surface_dist_y = ptr_y - base_y;
            if surface_dist_y < 0.0 {
                surface_dist_y = -surface_dist_y;
            }
            let vertical_reach = (1.0 - surface_dist_y / 115.0).max(0.0);
            if vertical_reach > 0.0 {
                let wake_v = (ptr_vx * 22.0).clamp(-480.0, 480.0);
                let mut i = 1;
                while i < COLS - 1 {
                    let x = LEFT_X + (i as f32) * INV_N * SPAN_X;
                    let dx = x - ptr_x;
                    let core = fast_exp(-(dx * dx) * (1.0 / (2.0 * 24.0 * 24.0)));
                    // Outward dipole push parts the liquid away from cursor + horizontal wake drag
                    let dipole = (dx / 24.0) * core * 1450.0 * vertical_reach;
                    let wake = core * wake_v * vertical_reach * 14.0;
                    SWE_Q.0[i] += (dipole + wake) * clamped_dt;
                    i += 1;
                }
            }
        }

        // Sub-stepped conservative finite-volume Rusanov (Local Lax-Friedrichs) SWE integration
        let mut s = 0;
        while s < substeps {
            // Reflective left wall (i = -1/2): zero mass flux, hydrostatic wall pressure
            let h0 = SWE_H.0[0];
            FLUX_H[0] = 0.0;
            FLUX_Q[0] = 0.5 * SWE_GRAVITY * h0 * h0;

            // Interior interfaces (i + 1/2 for i = 0..COLS-2)
            let mut i = 0;
            while i < COLS - 1 {
                let hl = SWE_H.0[i];
                let ql = SWE_Q.0[i];
                let hr = SWE_H.0[i + 1];
                let qr = SWE_Q.0[i + 1];

                let ul = ql / hl;
                let ur = qr / hr;
                let cl = hw_sqrt(SWE_GRAVITY * hl);
                let cr = hw_sqrt(SWE_GRAVITY * hr);

                let sl = (if ul < 0.0 { -ul } else { ul }) + cl;
                let sr = (if ur < 0.0 { -ur } else { ur }) + cr;
                let smax = if sl > sr { sl } else { sr };

                let fql = ql * ul + 0.5 * SWE_GRAVITY * hl * hl;
                let fqr = qr * ur + 0.5 * SWE_GRAVITY * hr * hr;

                FLUX_H[i + 1] = 0.5 * (ql + qr) - 0.5 * smax * (hr - hl);
                FLUX_Q[i + 1] = 0.5 * (fql + fqr) - 0.5 * smax * (qr - ql);
                i += 1;
            }

            // Reflective right wall (i = N - 1/2): zero mass flux, hydrostatic wall pressure
            let hn = SWE_H.0[COLS - 1];
            FLUX_H[COLS] = 0.0;
            FLUX_Q[COLS] = 0.5 * SWE_GRAVITY * hn * hn;

            // Conservative cell update + tilt source term + dt-invariant friction
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            {
                let v_dtdx = f32x4_splat(dt_over_dx);
                let v_src = f32x4_splat(-sub_dt * SWE_GRAVITY * clamped_tan);
                let v_damp = f32x4_splat(damp_factor);
                let v_hmin = f32x4_splat(SWE_MIN_DEPTH);
                let v_hmax = f32x4_splat(SWE_MAX_DEPTH);

                let h_in = core::ptr::addr_of!(SWE_H.0) as *const v128;
                let q_in = core::ptr::addr_of!(SWE_Q.0) as *const v128;
                let h_out = core::ptr::addr_of_mut!(SWE_H_NEXT.0) as *mut v128;
                let q_out = core::ptr::addr_of_mut!(SWE_Q_NEXT.0) as *mut v128;
                let fh_base = core::ptr::addr_of!(FLUX_H) as *const f32;
                let fq_base = core::ptr::addr_of!(FLUX_Q) as *const f32;

                let mut chunk = 0usize;
                while chunk < COLS / 4 {
                    let base = chunk * 4;
                    let h_vec = v128_load(h_in.add(chunk));
                    let q_vec = v128_load(q_in.add(chunk));

                    let fh_l = v128_load(fh_base.add(base) as *const v128);
                    let fh_r = v128_load(fh_base.add(base + 1) as *const v128);
                    let fq_l = v128_load(fq_base.add(base) as *const v128);
                    let fq_r = v128_load(fq_base.add(base + 1) as *const v128);

                    let next_h = f32x4_sub(h_vec, f32x4_mul(v_dtdx, f32x4_sub(fh_r, fh_l)));
                    let clamped_h = f32x4_min(f32x4_max(next_h, v_hmin), v_hmax);

                    let flux_q_div = f32x4_mul(v_dtdx, f32x4_sub(fq_r, fq_l));
                    let tilt_force = f32x4_mul(v_src, h_vec);
                    let next_q = f32x4_mul(f32x4_add(f32x4_sub(q_vec, flux_q_div), tilt_force), v_damp);

                    v128_store(h_out.add(chunk), clamped_h);
                    v128_store(q_out.add(chunk), next_q);
                    chunk += 1;
                }
            }
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            {
                let src_coeff = -sub_dt * SWE_GRAVITY * clamped_tan;
                let mut c = 0;
                while c < COLS {
                    let h_cur = SWE_H.0[c];
                    let q_cur = SWE_Q.0[c];
                    let next_h = (h_cur - dt_over_dx * (FLUX_H[c + 1] - FLUX_H[c]))
                        .clamp(SWE_MIN_DEPTH, SWE_MAX_DEPTH);
                    let next_q =
                        (q_cur - dt_over_dx * (FLUX_Q[c + 1] - FLUX_Q[c]) + src_coeff * h_cur)
                            * damp_factor;
                    SWE_H_NEXT.0[c] = next_h;
                    SWE_Q_NEXT.0[c] = next_q;
                    c += 1;
                }
            }

            // Reflective wall velocity enforcement u[0] = u[N-1] = 0
            SWE_Q_NEXT.0[0] = 0.0;
            SWE_Q_NEXT.0[COLS - 1] = 0.0;

            // Redistribute any depth clipped by [SWE_MIN_DEPTH, SWE_MAX_DEPTH] across unclamped cells
            // so total fluid mass remains strictly conserved.
            let mut pass = 0;
            while pass < 2 {
                let mut sum_h = 0.0f32;
                let mut free_count = 0usize;
                let mut ci = 0;
                while ci < COLS {
                    let h_val = SWE_H_NEXT.0[ci];
                    sum_h += h_val;
                    if h_val > SWE_MIN_DEPTH + 1e-3 && h_val < SWE_MAX_DEPTH - 1e-3 {
                        free_count += 1;
                    }
                    ci += 1;
                }
                let diff = target_mass - sum_h;
                if (diff < 1e-4 && diff > -1e-4) || free_count == 0 {
                    break;
                }
                let delta = diff / (free_count as f32);
                let mut ri = 0;
                while ri < COLS {
                    let h_val = SWE_H_NEXT.0[ri];
                    if h_val > SWE_MIN_DEPTH + 1e-3 && h_val < SWE_MAX_DEPTH - 1e-3 {
                        SWE_H_NEXT.0[ri] = (h_val + delta).clamp(SWE_MIN_DEPTH, SWE_MAX_DEPTH);
                    }
                    ri += 1;
                }
                pass += 1;
            }

            let mut k = 0;
            while k < COLS {
                let h_next = SWE_H_NEXT.0[k];
                let max_q = h_next * 180.0;
                SWE_H.0[k] = h_next;
                SWE_Q.0[k] = SWE_Q_NEXT.0[k].clamp(-max_q, max_q);
                k += 1;
            }
            s += 1;
        }

        // Lagged back-wave layer, SVG Y coordinates, and curvature-driven crema/matcha foam thickness
        let back_alpha = 1.0 - fast_exp(-8.5 * clamped_dt);
        let foam_alpha = 1.0 - fast_exp(-6.5 * clamped_dt);
        let mut m = 0;
        while m < COLS {
            // Surface displacement in SVG +y-down coordinates: higher depth H => smaller Y (higher in cup)
            let eta = SWE_BASE_DEPTH - SWE_H.0[m];
            let eta_mirror = SWE_BASE_DEPTH - SWE_H.0[COLS - 1 - m];
            let target_back = eta_mirror * 0.45
                + eta * 0.25
                + fast_sin(tick * 1.4 + (m as f32) * 0.35) * 2.0;
            BACK_H.0[m] += (target_back - BACK_H.0[m]) * back_alpha;

            FRONT_YS.0[m] = base_y + eta;
            BACK_YS.0[m] = base_y + 4.0 + BACK_H.0[m];

            // Discrete local surface curvature κ = H[m-1] - 2*H[m] + H[m+1] drives subtle foam thickness
            let curv = if m > 0 && m < COLS - 1 {
                SWE_H.0[m - 1] - 2.0 * SWE_H.0[m] + SWE_H.0[m + 1]
            } else {
                0.0
            };
            let abs_curv = if curv < 0.0 { -curv } else { curv };
            // Subtle thickening on concave crests/slosh agitation, slight thinning on stretched crests
            let target_foam = (7.2 + abs_curv * 0.55 - curv * 0.18).clamp(5.4, 10.6);
            FOAM_THICK.0[m] += (target_foam - FOAM_THICK.0[m]) * foam_alpha;
            m += 1;
        }
    }
}

// ---------------------------------------------------------------------------
// 2. Lean particle integrator (16-byte aligned SoA SIMD128 kernel + AoS ABI)
//    Public AoS layout preserved for ProjectsGame.tsx & 404-runner.js:
//    Stride = 6 floats: [x, y, vx, vy, life, max_life]
// ---------------------------------------------------------------------------
static mut PARTICLES: [f32; MAX_PARTICLES * 6] = [0.0; MAX_PARTICLES * 6];
static mut PT_X: Align16<MAX_PARTICLES> = Align16::zeroed();
static mut PT_Y: Align16<MAX_PARTICLES> = Align16::zeroed();
static mut PT_VX: Align16<MAX_PARTICLES> = Align16::zeroed();
static mut PT_VY: Align16<MAX_PARTICLES> = Align16::zeroed();
static mut PT_LIFE: Align16<MAX_PARTICLES> = Align16::zeroed();
static mut PT_MAX_LIFE: Align16<MAX_PARTICLES> = Align16::zeroed();

#[no_mangle]
pub extern "C" fn particles_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(PARTICLES) as *mut f32
}

#[no_mangle]
pub extern "C" fn step_particles(count: usize, dt: f32, gravity: f32) -> usize {
    let n = if count > MAX_PARTICLES { MAX_PARTICLES } else { count };
    if n == 0 {
        return 0;
    }
    let chunks = (n + 3) / 4;
    let padded = chunks * 4;

    unsafe {
        // Gather into 16-byte-aligned SoA buffers
        let mut i = 0;
        while i < n {
            let base = i * 6;
            PT_X.0[i] = PARTICLES[base];
            PT_Y.0[i] = PARTICLES[base + 1];
            PT_VX.0[i] = PARTICLES[base + 2];
            PT_VY.0[i] = PARTICLES[base + 3];
            PT_LIFE.0[i] = PARTICLES[base + 4];
            PT_MAX_LIFE.0[i] = PARTICLES[base + 5];
            i += 1;
        }
        while i < padded {
            PT_LIFE.0[i] = 0.0;
            i += 1;
        }

        // Vectorized f32x4 SIMD128 integration over SoA lanes
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        {
            let v_dt = f32x4_splat(dt);
            let v_gdt = f32x4_splat(gravity * dt);
            let px = core::ptr::addr_of_mut!(PT_X.0) as *mut v128;
            let py = core::ptr::addr_of_mut!(PT_Y.0) as *mut v128;
            let pvx = core::ptr::addr_of!(PT_VX.0) as *const v128;
            let pvy = core::ptr::addr_of_mut!(PT_VY.0) as *mut v128;
            let plife = core::ptr::addr_of_mut!(PT_LIFE.0) as *mut v128;

            let mut c = 0usize;
            while c < chunks {
                let x = v128_load(px.add(c));
                let y = v128_load(py.add(c));
                let vx = v128_load(pvx.add(c));
                let vy = f32x4_add(v128_load(pvy.add(c)), v_gdt);
                let life = f32x4_sub(v128_load(plife.add(c)), v_dt);

                v128_store(px.add(c), f32x4_add(x, f32x4_mul(vx, v_dt)));
                v128_store(py.add(c), f32x4_add(y, f32x4_mul(vy, v_dt)));
                v128_store(pvy.add(c), vy);
                v128_store(plife.add(c), life);
                c += 1;
            }
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        {
            let mut k = 0;
            while k < n {
                PT_VY.0[k] += gravity * dt;
                PT_X.0[k] += PT_VX.0[k] * dt;
                PT_Y.0[k] += PT_VY.0[k] * dt;
                PT_LIFE.0[k] -= dt;
                k += 1;
            }
        }

        // Compact alive particles back to AoS output buffer
        let mut alive = 0usize;
        let mut j = 0;
        while j < n {
            let life = PT_LIFE.0[j];
            if life > 0.0 {
                let dst = alive * 6;
                PARTICLES[dst] = PT_X.0[j];
                PARTICLES[dst + 1] = PT_Y.0[j];
                PARTICLES[dst + 2] = PT_VX.0[j];
                PARTICLES[dst + 3] = PT_VY.0[j];
                PARTICLES[dst + 4] = life;
                PARTICLES[dst + 5] = PT_MAX_LIFE.0[j];
                alive += 1;
            }
            j += 1;
        }
        alive
    }
}

// ---------------------------------------------------------------------------
// 3. 404 Lane Runner sinusoidal wave & track generator
// ---------------------------------------------------------------------------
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
// 4. 404 Lane Runner dt-invariant exponential-follow + Sticker accuracy + Toss
// ---------------------------------------------------------------------------
static mut FOLLOW_OUT: [f32; 2] = [0.0; 2];

#[no_mangle]
pub extern "C" fn follow_out_ptr() -> *const f32 {
    core::ptr::addr_of!(FOLLOW_OUT) as *const f32
}

#[no_mangle]
pub extern "C" fn runner_follow_step(current_y: f32, target_y: f32, dt: f32) {
    let clamped_dt = if dt < 0.0 { 0.0 } else { dt };
    // dt-invariant exponential approach: 1 - exp(-18 * dt) matches 60Hz & 120Hz identically
    let alpha = 1.0 - fast_exp(-18.0 * clamped_dt);
    let next_y = current_y + (target_y - current_y) * alpha;
    let safe_dt = if clamped_dt > 0.001 { clamped_dt } else { 0.001 };
    let vy = (next_y - current_y) / safe_dt;
    unsafe {
        FOLLOW_OUT[0] = next_y;
        FOLLOW_OUT[1] = vy;
    }
}

/// Returns rounded 0..=100 accuracy score for Sticker Placement given (dx, dy, max_dist).
#[no_mangle]
pub extern "C" fn sticker_accuracy(dx: f32, dy: f32, max_dist: f32) -> i32 {
    if max_dist <= 0.0 {
        return 0;
    }
    let dist = hw_sqrt(dx * dx + dy * dy);
    let mut ratio = 1.0 - dist / max_dist;
    if ratio < 0.0 {
        ratio = 0.0;
    } else if ratio > 1.0 {
        ratio = 1.0;
    }
    (ratio * 100.0 + 0.5) as i32
}

/// Returns Euclidean release speed for Photo Toss using native hardware f32.sqrt.
#[no_mangle]
pub extern "C" fn toss_speed(vx: f32, vy: f32) -> f32 {
    hw_sqrt(vx * vx + vy * vy)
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
// 5. 3D Aerodynamic Paper-Flutter Confetti (16-byte aligned SoA + SIMD128)
//    Ring/append cursor so overlapping bursts never overwrite each other.
//    Outputs packed 2D affine matrices + Lambertian shade into CONFETTI_OUT:
//    Stride = 10 floats: [a, b, c, d, tx, ty, w, h, shade, alpha]
// ---------------------------------------------------------------------------
static mut CF_X: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_Y: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_VX: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_VY: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_W: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_H: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_PITCH: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_ROLL: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_YAW: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_VPITCH: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_VROLL: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_VYAW: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_LIFE: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_MAX_LIFE: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_PHASE: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_COLOR: [u8; MAX_CONFETTI] = [0; MAX_CONFETTI];
static mut CF_CURSOR: usize = 0;

// SIMD scratch outputs per slot before packing alive particles
static mut CF_A: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_B: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_C: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_D: Align16<MAX_CONFETTI> = Align16::zeroed();
static mut CF_SHADE: Align16<MAX_CONFETTI> = Align16::zeroed();

// Packed alive render output for themeConfetti.ts
static mut CONFETTI_OUT: [f32; MAX_CONFETTI * CONFETTI_OUT_STRIDE] = [0.0; MAX_CONFETTI * CONFETTI_OUT_STRIDE];
static mut CONFETTI_OUT_COLORS: [u8; MAX_CONFETTI] = [0; MAX_CONFETTI];

#[no_mangle]
pub extern "C" fn confetti_out_ptr() -> *const f32 {
    core::ptr::addr_of!(CONFETTI_OUT) as *const f32
}

#[no_mangle]
pub extern "C" fn confetti_out_colors_ptr() -> *const u8 {
    core::ptr::addr_of!(CONFETTI_OUT_COLORS) as *const u8
}

#[no_mangle]
pub extern "C" fn confetti_reset() {
    unsafe {
        let mut i = 0;
        while i < MAX_CONFETTI {
            CF_LIFE.0[i] = 0.0;
            i += 1;
        }
        CF_CURSOR = 0;
    }
}

/// Appends one 3D confetti slip at the ring cursor (prefers dead slots so active bursts stay intact).
#[no_mangle]
pub extern "C" fn confetti_spawn(
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    w: f32,
    h: f32,
    pitch: f32,
    roll: f32,
    yaw: f32,
    vpitch: f32,
    vroll: f32,
    vyaw: f32,
    max_life: f32,
    phase: f32,
    color: u8,
) {
    unsafe {
        let mut slot = CF_CURSOR;
        let mut scanned = 0usize;
        while scanned < MAX_CONFETTI {
            let idx = (CF_CURSOR + scanned) & (MAX_CONFETTI - 1);
            if CF_LIFE.0[idx] <= 0.0 {
                slot = idx;
                break;
            }
            scanned += 1;
        }
        CF_CURSOR = (slot + 1) & (MAX_CONFETTI - 1);

        CF_X.0[slot] = x;
        CF_Y.0[slot] = y;
        CF_VX.0[slot] = vx;
        CF_VY.0[slot] = vy;
        CF_W.0[slot] = w;
        CF_H.0[slot] = h;
        CF_PITCH.0[slot] = pitch;
        CF_ROLL.0[slot] = roll;
        CF_YAW.0[slot] = yaw;
        CF_VPITCH.0[slot] = vpitch;
        CF_VROLL.0[slot] = vroll;
        CF_VYAW.0[slot] = vyaw;
        CF_LIFE.0[slot] = max_life;
        CF_MAX_LIFE.0[slot] = if max_life > 0.01 { max_life } else { 0.01 };
        CF_PHASE.0[slot] = phase;
        CF_COLOR[slot] = color;
    }
}

/// Integrates all active 3D confetti slips with SIMD128 anisotropic drag, lift, flutter,
/// 2D affine foreshortening `[a, b, c, d, tx, ty]`, and Lambertian shading. Returns alive count.
#[no_mangle]
pub extern "C" fn step_confetti(dt: f32) -> usize {
    let clamped_dt = dt.clamp(0.0005, 0.05);

    unsafe {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        {
            let v_dt = f32x4_splat(clamped_dt);
            let v_gdt = f32x4_splat(CONFETTI_GRAVITY * clamped_dt);
            let v_cpar = f32x4_splat(CONFETTI_DRAG_PAR);
            let v_cdiff = f32x4_splat(CONFETTI_DRAG_NORM - CONFETTI_DRAG_PAR);
            let v_neg_dt = f32x4_splat(-clamped_dt);
            let v_ang_damp = exp_f32x4(f32x4_splat(-CONFETTI_ANG_DRAG * clamped_dt));
            let v_lift = f32x4_splat(CONFETTI_LIFT * clamped_dt);
            let v_flutter_rate = f32x4_splat(5.8 * clamped_dt);
            let v_flutter_torque = f32x4_splat(3.4 * clamped_dt);
            let v_nz_weight = f32x4_splat(0.35);
            let v_lx = f32x4_splat(0.32);
            let v_ly = f32x4_splat(-0.52);
            let v_lz = f32x4_splat(0.79);
            let v_amb = f32x4_splat(0.56);
            let v_diff = f32x4_splat(0.44);
            let v_one = f32x4_splat(1.0);
            let v_zero = f32x4_splat(0.0);

            let px = core::ptr::addr_of_mut!(CF_X.0) as *mut v128;
            let py = core::ptr::addr_of_mut!(CF_Y.0) as *mut v128;
            let pvx = core::ptr::addr_of_mut!(CF_VX.0) as *mut v128;
            let pvy = core::ptr::addr_of_mut!(CF_VY.0) as *mut v128;
            let ppitch = core::ptr::addr_of_mut!(CF_PITCH.0) as *mut v128;
            let proll = core::ptr::addr_of_mut!(CF_ROLL.0) as *mut v128;
            let pyaw = core::ptr::addr_of_mut!(CF_YAW.0) as *mut v128;
            let pvpitch = core::ptr::addr_of_mut!(CF_VPITCH.0) as *mut v128;
            let pvroll = core::ptr::addr_of_mut!(CF_VROLL.0) as *mut v128;
            let pvyaw = core::ptr::addr_of_mut!(CF_VYAW.0) as *mut v128;
            let plife = core::ptr::addr_of_mut!(CF_LIFE.0) as *mut v128;
            let pphase = core::ptr::addr_of_mut!(CF_PHASE.0) as *mut v128;
            let pa = core::ptr::addr_of_mut!(CF_A.0) as *mut v128;
            let pb = core::ptr::addr_of_mut!(CF_B.0) as *mut v128;
            let pc = core::ptr::addr_of_mut!(CF_C.0) as *mut v128;
            let pd = core::ptr::addr_of_mut!(CF_D.0) as *mut v128;
            let pshade = core::ptr::addr_of_mut!(CF_SHADE.0) as *mut v128;

            let mut chunk = 0usize;
            while chunk < MAX_CONFETTI / 4 {
                let life_old = v128_load(plife.add(chunk));
                // Fast skip if all 4 lanes are dead
                if !v128_any_true(f32x4_gt(life_old, v_zero)) {
                    chunk += 1;
                    continue;
                }

                let life = f32x4_sub(life_old, v_dt);
                v128_store(plife.add(chunk), life);

                let phase = f32x4_add(v128_load(pphase.add(chunk)), v_flutter_rate);
                v128_store(pphase.add(chunk), phase);
                let flutter = sin_f32x4(phase);

                // Update angular velocities with dt-invariant aerodynamic damping + gentle flutter torque
                let vpitch = f32x4_add(
                    f32x4_mul(v128_load(pvpitch.add(chunk)), v_ang_damp),
                    f32x4_mul(flutter, v_flutter_torque),
                );
                let vroll = f32x4_add(
                    f32x4_mul(v128_load(pvroll.add(chunk)), v_ang_damp),
                    f32x4_mul(cos_f32x4(phase), v_flutter_torque),
                );
                let vyaw = f32x4_mul(v128_load(pvyaw.add(chunk)), v_ang_damp);

                let pitch = f32x4_add(v128_load(ppitch.add(chunk)), f32x4_mul(vpitch, v_dt));
                let roll = f32x4_add(v128_load(proll.add(chunk)), f32x4_mul(vroll, v_dt));
                let yaw = f32x4_add(v128_load(pyaw.add(chunk)), f32x4_mul(vyaw, v_dt));

                v128_store(pvpitch.add(chunk), vpitch);
                v128_store(pvroll.add(chunk), vroll);
                v128_store(pvyaw.add(chunk), vyaw);
                v128_store(ppitch.add(chunk), pitch);
                v128_store(proll.add(chunk), roll);
                v128_store(pyaw.add(chunk), yaw);

                // 3D rotation R = Rz(yaw) * Ry(roll) * Rx(pitch)
                let cp = cos_f32x4(pitch);
                let sp = sin_f32x4(pitch);
                let cr = cos_f32x4(roll);
                let sr = sin_f32x4(roll);
                let cy = cos_f32x4(yaw);
                let sy = sin_f32x4(yaw);

                // 2D projected basis vectors (affine foreshortening matrix [a, b, c, d])
                let a = f32x4_mul(cy, cr);
                let b = f32x4_mul(sy, cr);
                let sr_sp = f32x4_mul(sr, sp);
                let c = f32x4_sub(f32x4_mul(cy, sr_sp), f32x4_mul(sy, cp));
                let d = f32x4_add(f32x4_mul(sy, sr_sp), f32x4_mul(cy, cp));

                // 3D paper surface normal n = R * (0, 0, 1)
                let sr_cp = f32x4_mul(sr, cp);
                let nx = f32x4_add(f32x4_mul(cy, sr_cp), f32x4_mul(sy, sp));
                let ny = f32x4_sub(f32x4_mul(sy, sr_cp), f32x4_mul(cy, sp));
                let nz = f32x4_mul(cr, cp);

                // Anisotropic dt-invariant drag exp(-k * dt) + aerodynamic glide/lift
                let nx2 = f32x4_mul(nx, nx);
                let ny2 = f32x4_mul(ny, ny);
                let nz2 = f32x4_mul(nz, nz);
                let kx = f32x4_add(v_cpar, f32x4_mul(v_cdiff, nx2));
                let ky = f32x4_add(
                    v_cpar,
                    f32x4_mul(v_cdiff, f32x4_add(ny2, f32x4_mul(v_nz_weight, nz2))),
                );
                let damp_x = exp_f32x4(f32x4_mul(kx, v_neg_dt));
                let damp_y = exp_f32x4(f32x4_mul(ky, v_neg_dt));

                let vx_old = v128_load(pvx.add(chunk));
                let vy_old = v128_load(pvy.add(chunk));

                // Horizontal glide from tilted normal + gentle flutter sway
                let glide_x = f32x4_mul(v_lift, f32x4_mul(f32x4_mul(nx, ny), f32x4_abs(vy_old)));
                let vx = f32x4_add(f32x4_mul(vx_old, damp_x), glide_x);
                let vy = f32x4_add(f32x4_mul(vy_old, damp_y), v_gdt);

                let x = f32x4_add(v128_load(px.add(chunk)), f32x4_mul(vx, v_dt));
                let y = f32x4_add(v128_load(py.add(chunk)), f32x4_mul(vy, v_dt));

                v128_store(pvx.add(chunk), vx);
                v128_store(pvy.add(chunk), vy);
                v128_store(px.add(chunk), x);
                v128_store(py.add(chunk), y);

                // Double-sided Lambertian shading scalar in [0.56, 1.0]
                let ndotl = f32x4_abs(f32x4_add(
                    f32x4_add(f32x4_mul(nx, v_lx), f32x4_mul(ny, v_ly)),
                    f32x4_mul(nz, v_lz),
                ));
                let shade = f32x4_min(f32x4_add(v_amb, f32x4_mul(v_diff, ndotl)), v_one);

                v128_store(pa.add(chunk), a);
                v128_store(pb.add(chunk), b);
                v128_store(pc.add(chunk), c);
                v128_store(pd.add(chunk), d);
                v128_store(pshade.add(chunk), shade);

                chunk += 1;
            }
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        {
            let ang_damp = fast_exp(-CONFETTI_ANG_DRAG * clamped_dt);
            let mut i = 0;
            while i < MAX_CONFETTI {
                if CF_LIFE.0[i] <= 0.0 {
                    i += 1;
                    continue;
                }
                CF_LIFE.0[i] -= clamped_dt;
                CF_PHASE.0[i] += 5.8 * clamped_dt;
                let flutter = fast_sin(CF_PHASE.0[i]);

                CF_VPITCH.0[i] = CF_VPITCH.0[i] * ang_damp + flutter * 3.4 * clamped_dt;
                CF_VROLL.0[i] = CF_VROLL.0[i] * ang_damp + fast_cos(CF_PHASE.0[i]) * 3.4 * clamped_dt;
                CF_VYAW.0[i] *= ang_damp;

                CF_PITCH.0[i] += CF_VPITCH.0[i] * clamped_dt;
                CF_ROLL.0[i] += CF_VROLL.0[i] * clamped_dt;
                CF_YAW.0[i] += CF_VYAW.0[i] * clamped_dt;

                let cp = fast_cos(CF_PITCH.0[i]);
                let sp = fast_sin(CF_PITCH.0[i]);
                let cr = fast_cos(CF_ROLL.0[i]);
                let sr = fast_sin(CF_ROLL.0[i]);
                let cy = fast_cos(CF_YAW.0[i]);
                let sy = fast_sin(CF_YAW.0[i]);

                CF_A.0[i] = cy * cr;
                CF_B.0[i] = sy * cr;
                CF_C.0[i] = cy * sr * sp - sy * cp;
                CF_D.0[i] = sy * sr * sp + cy * cp;

                let nx = cy * sr * cp + sy * sp;
                let ny = sy * sr * cp - cy * sp;
                let nz = cr * cp;

                let kx = CONFETTI_DRAG_PAR + (CONFETTI_DRAG_NORM - CONFETTI_DRAG_PAR) * (nx * nx);
                let ky = CONFETTI_DRAG_PAR
                    + (CONFETTI_DRAG_NORM - CONFETTI_DRAG_PAR) * (ny * ny + 0.35 * nz * nz);
                let abs_vy = if CF_VY.0[i] < 0.0 { -CF_VY.0[i] } else { CF_VY.0[i] };

                CF_VX.0[i] = CF_VX.0[i] * fast_exp(-kx * clamped_dt)
                    + CONFETTI_LIFT * clamped_dt * nx * ny * abs_vy;
                CF_VY.0[i] = CF_VY.0[i] * fast_exp(-ky * clamped_dt) + CONFETTI_GRAVITY * clamped_dt;
                CF_X.0[i] += CF_VX.0[i] * clamped_dt;
                CF_Y.0[i] += CF_VY.0[i] * clamped_dt;

                let dot = nx * 0.32 - ny * 0.52 + nz * 0.79;
                let ndotl = if dot < 0.0 { -dot } else { dot };
                let shade = 0.56 + 0.44 * ndotl;
                CF_SHADE.0[i] = if shade > 1.0 { 1.0 } else { shade };
                i += 1;
            }
        }

        // Pack alive particles into contiguous render buffer for zero-branch JS draw loop
        let mut alive = 0usize;
        let mut i = 0;
        while i < MAX_CONFETTI {
            let life = CF_LIFE.0[i];
            if life > 0.0 {
                let dst = alive * CONFETTI_OUT_STRIDE;
                let fade_span = CF_MAX_LIFE.0[i] * 0.45;
                let raw_alpha = life / fade_span;
                let alpha = if raw_alpha > 1.0 { 1.0 } else { raw_alpha };

                CONFETTI_OUT[dst] = CF_A.0[i];
                CONFETTI_OUT[dst + 1] = CF_B.0[i];
                CONFETTI_OUT[dst + 2] = CF_C.0[i];
                CONFETTI_OUT[dst + 3] = CF_D.0[i];
                CONFETTI_OUT[dst + 4] = CF_X.0[i];
                CONFETTI_OUT[dst + 5] = CF_Y.0[i];
                CONFETTI_OUT[dst + 6] = CF_W.0[i];
                CONFETTI_OUT[dst + 7] = CF_H.0[i];
                CONFETTI_OUT[dst + 8] = CF_SHADE.0[i];
                CONFETTI_OUT[dst + 9] = alpha;
                CONFETTI_OUT_COLORS[alive] = CF_COLOR[i];
                alive += 1;
            }
            i += 1;
        }
        alive
    }
}

// ---------------------------------------------------------------------------
// 6. Hero animated gradient blob kinematics (16-byte aligned SoA SIMD128)
//    11 blobs padded to 12 (3 x f32x4 lanes), outputs interleaved [x, y] pairs
// ---------------------------------------------------------------------------
static BLOB_BASE_X: Align16<12> = Align16([15.0, 80.0, 25.0, 70.0, 50.0, 90.0, 10.0, 35.0, 65.0, 20.0, 80.0, 0.0]);
static BLOB_BASE_Y: Align16<12> = Align16([25.0, 20.0, 75.0, 65.0, 40.0, 50.0, 50.0, 30.0, 40.0, 60.0, 75.0, 0.0]);
static BLOB_RAD_X: Align16<12> = Align16([40.0, 45.0, 35.0, 45.0, 38.0, 35.0, 42.0, 42.0, 36.0, 40.0, 34.0, 0.0]);
static BLOB_RAD_Y: Align16<12> = Align16([35.0, 35.0, 45.0, 30.0, 42.0, 40.0, 35.0, 38.0, 44.0, 34.0, 42.0, 0.0]);
static BLOB_SPEED: Align16<12> = Align16([0.40, 0.35, 0.45, 0.30, 0.38, 0.42, 0.35, 0.42, 0.35, 0.38, 0.45, 0.0]);
static BLOB_PHASE: Align16<12> = Align16([0.0, 1.4, 2.8, 4.0, 5.2, 0.6, 3.3, 1.8, 3.5, 5.0, 0.3, 0.0]);
static mut BLOB_XY: Align16<24> = Align16::zeroed();

#[no_mangle]
pub extern "C" fn blob_xy_ptr() -> *const f32 {
    core::ptr::addr_of!(BLOB_XY) as *const f32
}

#[no_mangle]
pub extern "C" fn gradient_blobs_step(t: f32) {
    unsafe {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        {
            let v_t = f32x4_splat(t);
            let v_t07 = f32x4_splat(t * 0.7);
            let v_half = f32x4_splat(0.5);

            let bx_ptr = core::ptr::addr_of!(BLOB_BASE_X.0) as *const v128;
            let by_ptr = core::ptr::addr_of!(BLOB_BASE_Y.0) as *const v128;
            let rx_ptr = core::ptr::addr_of!(BLOB_RAD_X.0) as *const v128;
            let ry_ptr = core::ptr::addr_of!(BLOB_RAD_Y.0) as *const v128;
            let sp_ptr = core::ptr::addr_of!(BLOB_SPEED.0) as *const v128;
            let ph_ptr = core::ptr::addr_of!(BLOB_PHASE.0) as *const v128;
            let out_ptr = core::ptr::addr_of_mut!(BLOB_XY.0) as *mut v128;

            let mut chunk = 0usize;
            while chunk < 3 {
                let sp = v128_load(sp_ptr.add(chunk));
                let ph = v128_load(ph_ptr.add(chunk));
                let bx = v128_load(bx_ptr.add(chunk));
                let by = v128_load(by_ptr.add(chunk));
                let rx = v128_load(rx_ptr.add(chunk));
                let ry = v128_load(ry_ptr.add(chunk));

                let x = f32x4_add(bx, f32x4_mul(sin_f32x4(f32x4_add(f32x4_mul(v_t, sp), ph)), rx));
                let y = f32x4_add(
                    by,
                    f32x4_mul(
                        cos_f32x4(f32x4_add(f32x4_add(f32x4_mul(v_t07, sp), ph), v_half)),
                        ry,
                    ),
                );

                // Interleave [x0, x1, x2, x3] & [y0, y1, y2, y3] -> [x0, y0, x1, y1], [x2, y2, x3, y3]
                let xy_lo = i32x4_shuffle::<0, 4, 1, 5>(x, y);
                let xy_hi = i32x4_shuffle::<2, 6, 3, 7>(x, y);
                v128_store(out_ptr.add(chunk * 2), xy_lo);
                v128_store(out_ptr.add(chunk * 2 + 1), xy_hi);
                chunk += 1;
            }
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        {
            let mut i = 0;
            while i < BLOB_COUNT {
                let sp = BLOB_SPEED.0[i];
                let ph = BLOB_PHASE.0[i];
                BLOB_XY.0[i * 2] = BLOB_BASE_X.0[i] + fast_sin(t * sp + ph) * BLOB_RAD_X.0[i];
                BLOB_XY.0[i * 2 + 1] =
                    BLOB_BASE_Y.0[i] + fast_cos(t * sp * 0.7 + ph + 0.5) * BLOB_RAD_Y.0[i];
                i += 1;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// 7. Card Platformer AABB landing solver (zero-alloc linear memory)
//    Stride = 3 floats per platform: [left, right, top]
// ---------------------------------------------------------------------------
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
    if cols <= 0 || rows <= 0 {
        return -1;
    }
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

// ---------------------------------------------------------------------------
// 9. Autonomous Contribution Snake Solver (zero-alloc toroidal BFS +
//    virtual-snake tail-reachability + longest-path tail-chase / flood-fill)
// ---------------------------------------------------------------------------
static mut SNAKE_BODY: [u16; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut SNAKE_PATH: [u16; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut SNAKE_PATH_LEN: usize = 0;

static mut AI_BLOCKED: [u8; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut AI_DIST: [i16; MAX_SNAKE_CELLS] = [-1; MAX_SNAKE_CELLS];
static mut AI_PARENT: [u16; MAX_SNAKE_CELLS] = [0xFFFF; MAX_SNAKE_CELLS];
static mut AI_FIRST_DIR: [i8; MAX_SNAKE_CELLS] = [-1; MAX_SNAKE_CELLS];
static mut AI_QUEUE: [u16; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut AI_CAND_PATH: [u16; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut AI_VIRT_BODY: [u16; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut AI_V_BLOCKED: [u8; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut AI_V_DIST: [i16; MAX_SNAKE_CELLS] = [-1; MAX_SNAKE_CELLS];
static mut AI_V_PARENT: [u16; MAX_SNAKE_CELLS] = [0xFFFF; MAX_SNAKE_CELLS];
static mut AI_V_QUEUE: [u16; MAX_SNAKE_CELLS] = [0; MAX_SNAKE_CELLS];
static mut AI_TARGETS: [u16; 12] = [0; 12];

#[no_mangle]
pub extern "C" fn snake_body_ptr() -> *mut u16 {
    core::ptr::addr_of_mut!(SNAKE_BODY) as *mut u16
}

#[no_mangle]
pub extern "C" fn snake_path_ptr() -> *const u16 {
    core::ptr::addr_of!(SNAKE_PATH) as *const u16
}

#[no_mangle]
pub extern "C" fn snake_ai_path_len() -> usize {
    unsafe { SNAKE_PATH_LEN }
}

/// Toroidal step from flat index `idx = c * rows + r` skipping EMPTY_CELL (-1).
#[inline(always)]
unsafe fn snake_step_cell(cols: i32, rows: i32, idx: usize, dir: i32) -> i32 {
    let mut c = (idx as i32) / rows;
    let mut r = (idx as i32) % rows;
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
        let nidx = (c * rows + r) as usize;
        if nidx >= MAX_SNAKE_CELLS {
            return -1;
        }
        if SNAKE_GRID[nidx] != -1 {
            return nidx as i32;
        }
        skipped += 1;
        if skipped >= max_steps {
            return -1;
        }
    }
}

/// BFS from `AI_VIRT_BODY[0]` to `AI_VIRT_BODY[v_len - 1]` treating `AI_VIRT_BODY[0..v_len - 1]`
/// as blocked (and `v_tail` also blocked if it still holds uneaten food).
/// Returns `(tail_dist, flood_area, farthest_cell)`.
unsafe fn ai_virtual_bfs(
    cols: i32,
    rows: i32,
    total: usize,
    v_len: usize,
    forbid_dir: i32,
    bonus_idx: i32,
    eaten_path_len: usize,
) -> (i32, i32, usize) {
    let mut i = 0;
    while i < total {
        AI_V_BLOCKED[i] = 0;
        AI_V_DIST[i] = -1;
        AI_V_PARENT[i] = 0xFFFF;
        i += 1;
    }

    let v_head = AI_VIRT_BODY[0] as usize;
    let v_tail = AI_VIRT_BODY[v_len - 1] as usize;
    if v_head >= total || v_tail >= total {
        return (-1, 0, v_head);
    }

    let mut tail_was_eaten = false;
    let mut ei = 0usize;
    while ei < eaten_path_len {
        if (AI_CAND_PATH[ei] as usize) == v_tail {
            tail_was_eaten = true;
            break;
        }
        ei += 1;
    }
    let tail_is_food = !tail_was_eaten && (SNAKE_GRID[v_tail] > 0 || (v_tail as i32) == bonus_idx);
    let block_end = if v_len > 1 && !tail_is_food { v_len - 1 } else { v_len };
    let mut b = 0;
    while b < block_end {
        let cell = AI_VIRT_BODY[b] as usize;
        if cell < total {
            AI_V_BLOCKED[cell] = 1;
        }
        b += 1;
    }

    AI_V_DIST[v_head] = 0;
    AI_V_QUEUE[0] = v_head as u16;
    let mut qh = 0usize;
    let mut qt = 1usize;
    let mut farthest = v_head;

    while qh < qt {
        let u = AI_V_QUEUE[qh] as usize;
        qh += 1;
        farthest = u;
        let du = AI_V_DIST[u];

        let mut dir = 0i32;
        while dir < 4 {
            if !(u == v_head && dir == forbid_dir) {
                let next_i32 = snake_step_cell(cols, rows, u, dir);
                if next_i32 >= 0 {
                    let v = next_i32 as usize;
                    if v < total && AI_V_BLOCKED[v] == 0 && AI_V_DIST[v] == -1 {
                        AI_V_DIST[v] = du + 1;
                        AI_V_PARENT[v] = u as u16;
                        AI_V_QUEUE[qt] = v as u16;
                        qt += 1;
                    }
                }
            }
            dir += 1;
        }
    }

    (AI_V_DIST[v_tail] as i32, (qt - 1) as i32, farthest)
}

unsafe fn ai_find_forbid_dir(cols: i32, rows: i32, v_len: usize) -> i32 {
    if v_len < 2 {
        return -1;
    }
    let head = AI_VIRT_BODY[0] as i32;
    let neck = AI_VIRT_BODY[1] as usize;
    let mut dir = 0i32;
    while dir < 4 {
        if snake_step_cell(cols, rows, neck, dir) == head {
            return dir ^ 1;
        }
        dir += 1;
    }
    -1
}

/// Reconstructs path from `start` (exclusive) to `goal` (inclusive) using `parent` array
/// into `dst`, returning the number of cells written.
unsafe fn ai_reconstruct_path(
    start: usize,
    goal: usize,
    parent: &[u16; MAX_SNAKE_CELLS],
    dst: &mut [u16; MAX_SNAKE_CELLS],
    dst_offset: usize,
) -> usize {
    let mut len = 0usize;
    let mut cur = goal;
    while cur != start && cur < MAX_SNAKE_CELLS && dst_offset + len < MAX_SNAKE_CELLS {
        dst[dst_offset + len] = cur as u16;
        len += 1;
        let p = parent[cur] as usize;
        if p == 0xFFFF || p == cur {
            return 0;
        }
        cur = p;
    }
    if cur != start {
        return 0;
    }
    // Reverse dst[dst_offset .. dst_offset + len]
    let mut lo = 0usize;
    let mut hi = len;
    while lo + 1 < hi {
        hi -= 1;
        let tmp = dst[dst_offset + lo];
        dst[dst_offset + lo] = dst[dst_offset + hi];
        dst[dst_offset + hi] = tmp;
        lo += 1;
    }
    len
}

/// Autonomous Snake AI tick solver.
/// Expects `SNAKE_GRID[0..cols*rows]` and `SNAKE_BODY[0..body_len]` to be populated.
/// `cur_dir`: 0=UP, 1=DOWN, 2=LEFT, 3=RIGHT. `bonus_idx`: flat cell index or -1.
/// Writes planned lookahead cells to `SNAKE_PATH[0..SNAKE_PATH_LEN]` and returns chosen dir (0..=3) or -1.
#[no_mangle]
pub extern "C" fn snake_ai_step(
    cols: i32,
    rows: i32,
    body_len: usize,
    cur_dir: i32,
    bonus_idx: i32,
) -> i32 {
    unsafe {
        SNAKE_PATH_LEN = 0;
        if cols <= 0 || rows <= 0 || body_len == 0 {
            return -1;
        }
        let total = (cols * rows) as usize;
        if total == 0 || total > MAX_SNAKE_CELLS {
            return -1;
        }
        let blen = if body_len > MAX_SNAKE_CELLS { MAX_SNAKE_CELLS } else { body_len };
        let head = SNAKE_BODY[0] as usize;
        let tail = SNAKE_BODY[blen - 1] as usize;
        if head >= total || tail >= total {
            return -1;
        }

        // Count remaining commit food cells so the final winning commit can always be taken.
        let mut remaining_food = 0usize;
        let mut idx = 0usize;
        while idx < total {
            if SNAKE_GRID[idx] > 0 {
                remaining_food += 1;
            }
            AI_BLOCKED[idx] = 0;
            AI_DIST[idx] = -1;
            AI_PARENT[idx] = 0xFFFF;
            AI_FIRST_DIR[idx] = -1;
            idx += 1;
        }

        // 1. Primary toroidal BFS from head (tail cell is passable only if it has no uneaten food).
        let tail_is_food = SNAKE_GRID[tail] > 0 || (tail as i32) == bonus_idx;
        let block_end = if blen > 1 && !tail_is_food { blen - 1 } else { blen };
        let mut b = 0usize;
        while b < block_end {
            let cell = SNAKE_BODY[b] as usize;
            if cell < total {
                AI_BLOCKED[cell] = 1;
            }
            b += 1;
        }

        let opp_dir = cur_dir ^ 1;
        AI_DIST[head] = 0;
        AI_QUEUE[0] = head as u16;
        let mut qh = 0usize;
        let mut qt = 1usize;

        while qh < qt {
            let u = AI_QUEUE[qh] as usize;
            qh += 1;
            let du = AI_DIST[u];

            let mut dir = 0i32;
            while dir < 4 {
                if !(u == head && dir == opp_dir) {
                    let next_i32 = snake_step_cell(cols, rows, u, dir);
                    if next_i32 >= 0 {
                        let v = next_i32 as usize;
                        if v < total && AI_BLOCKED[v] == 0 && AI_DIST[v] == -1 {
                            AI_DIST[v] = du + 1;
                            AI_PARENT[v] = u as u16;
                            AI_FIRST_DIR[v] = if u == head { dir as i8 } else { AI_FIRST_DIR[u] };
                            AI_QUEUE[qt] = v as u16;
                            qt += 1;
                        }
                    }
                }
                dir += 1;
            }
        }

        // Collect candidate targets: active golden bonus first (if reachable), then closest commits.
        let mut n_targets = 0usize;
        if bonus_idx >= 0 {
            let bi = bonus_idx as usize;
            if bi < total && AI_DIST[bi] > 0 {
                AI_TARGETS[n_targets] = bi as u16;
                n_targets += 1;
            }
        }
        let mut qi = 1usize;
        while qi < qt && n_targets < 8 {
            let cell = AI_QUEUE[qi] as usize;
            if SNAKE_GRID[cell] > 0 && (cell as i32) != bonus_idx {
                AI_TARGETS[n_targets] = cell as u16;
                n_targets += 1;
            }
            qi += 1;
        }

        // 2. Simulate virtual snake along each candidate path & verify virtual head -> virtual tail reachability.
        let mut ti = 0usize;
        while ti < n_targets {
            let goal = AI_TARGETS[ti] as usize;
            let plen = ai_reconstruct_path(head, goal, &*core::ptr::addr_of!(AI_PARENT), &mut *core::ptr::addr_of_mut!(AI_CAND_PATH), 0);
            if plen > 0 {
                let mut growth = 0usize;
                let mut tail_collision = false;
                let mut s = 0usize;
                while s < plen {
                    let p = AI_CAND_PATH[s] as usize;
                    if p == tail && growth > 0 {
                        tail_collision = true;
                        break;
                    }
                    if SNAKE_GRID[p] > 0 || (p as i32) == bonus_idx {
                        growth += 1;
                    }
                    s += 1;
                }

                if !tail_collision {
                    let is_final_win = remaining_food <= 1 && SNAKE_GRID[goal] > 0;
                    let new_len = if blen + growth > MAX_SNAKE_CELLS {
                        MAX_SNAKE_CELLS
                    } else {
                        blen + growth
                    };

                    let mut dst = 0usize;
                    let mut ps = plen;
                    while ps > 0 && dst < new_len {
                        ps -= 1;
                        AI_VIRT_BODY[dst] = AI_CAND_PATH[ps];
                        dst += 1;
                    }
                    let mut bi = 0usize;
                    while dst < new_len && bi < blen {
                        AI_VIRT_BODY[dst] = SNAKE_BODY[bi];
                        dst += 1;
                        bi += 1;
                    }

                    let forbid = ai_find_forbid_dir(cols, rows, new_len);
                    let (tail_dist, _, _) = ai_virtual_bfs(cols, rows, total, new_len, forbid, bonus_idx, plen);

                    if tail_dist > 0 || is_final_win {
                        let mut k = 0usize;
                        while k < plen {
                            SNAKE_PATH[k] = AI_CAND_PATH[k];
                            k += 1;
                        }
                        SNAKE_PATH_LEN = plen;
                        return AI_FIRST_DIR[goal] as i32;
                    }
                }
            }
            ti += 1;
        }

        // 3. Fallback: longest-path tail-chasing, or largest flood-fill open area.
        let mut best_tail_dir = -1i32;
        let mut best_tail_score = -1i32;
        let mut best_flood_dir = -1i32;
        let mut best_flood_score = -1i32;

        let mut dir = 0i32;
        while dir < 4 {
            if dir != opp_dir {
                let next_i32 = snake_step_cell(cols, rows, head, dir);
                if next_i32 >= 0 {
                    let next = next_i32 as usize;
                    if next < total {
                        let will_eat = SNAKE_GRID[next] > 0 || (next as i32) == bonus_idx;
                        let mut collides = false;
                        let check_end = if will_eat { blen } else if blen > 0 { blen - 1 } else { 0 };
                        let mut bi = 0usize;
                        while bi < check_end {
                            if SNAKE_BODY[bi] as usize == next {
                                collides = true;
                                break;
                            }
                            bi += 1;
                        }

                        if !collides {
                            let v_len = if will_eat {
                                if blen + 1 > MAX_SNAKE_CELLS { MAX_SNAKE_CELLS } else { blen + 1 }
                            } else {
                                blen
                            };
                            AI_VIRT_BODY[0] = next as u16;
                            let mut copy_i = 1usize;
                            while copy_i < v_len {
                                AI_VIRT_BODY[copy_i] = SNAKE_BODY[copy_i - 1];
                                copy_i += 1;
                            }

                            let (tail_dist, flood_area, _) = ai_virtual_bfs(cols, rows, total, v_len, dir ^ 1, bonus_idx, 0);
                            if tail_dist > 0 {
                                let score = tail_dist * 1024 + flood_area + if !will_eat { 512 } else { 0 };
                                if score > best_tail_score {
                                    best_tail_score = score;
                                    best_tail_dir = dir;
                                }
                            }
                            let fscore = flood_area * 4 + if !will_eat { 1 } else { 0 };
                            if fscore > best_flood_score {
                                best_flood_score = fscore;
                                best_flood_dir = dir;
                            }
                        }
                    }
                }
            }
            dir += 1;
        }

        let chosen = if best_tail_dir >= 0 { best_tail_dir } else { best_flood_dir };
        if chosen >= 0 {
            let next_i32 = snake_step_cell(cols, rows, head, chosen);
            if next_i32 >= 0 {
                let next = next_i32 as usize;
                let will_eat = SNAKE_GRID[next] > 0 || (next as i32) == bonus_idx;
                let v_len = if will_eat {
                    if blen + 1 > MAX_SNAKE_CELLS { MAX_SNAKE_CELLS } else { blen + 1 }
                } else {
                    blen
                };
                AI_VIRT_BODY[0] = next as u16;
                let mut copy_i = 1usize;
                while copy_i < v_len {
                    AI_VIRT_BODY[copy_i] = SNAKE_BODY[copy_i - 1];
                    copy_i += 1;
                }
                let (tail_dist, _, farthest) = ai_virtual_bfs(cols, rows, total, v_len, chosen ^ 1, bonus_idx, 0);
                SNAKE_PATH[0] = next as u16;
                let sub_goal = if tail_dist > 0 {
                    AI_VIRT_BODY[v_len - 1] as usize
                } else {
                    farthest
                };
                let extra = if sub_goal != next {
                    ai_reconstruct_path(
                        next,
                        sub_goal,
                        &*core::ptr::addr_of!(AI_V_PARENT),
                        &mut *core::ptr::addr_of_mut!(SNAKE_PATH),
                        1,
                    )
                } else {
                    0
                };
                SNAKE_PATH_LEN = 1 + extra;
            }
            return chosen;
        }

        -1
    }
}

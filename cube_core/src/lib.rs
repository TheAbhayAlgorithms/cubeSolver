use std::sync::OnceLock;
use wasm_bindgen::prelude::*;
use serde::{Deserialize, Serialize};
use kewb::{CubieCube, FaceCube, Solver, DataTable, Move};

static DATA_TABLE: OnceLock<DataTable> = OnceLock::new();

fn get_data_table() -> &'static DataTable {
    DATA_TABLE.get_or_init(|| {
        DataTable::default()
    })
}

#[wasm_bindgen]
pub fn init_solver() {
    let _ = get_data_table();
}

#[derive(Serialize, Deserialize)]
pub struct MoveStep {
    pub notation: String,
    pub name: String,
    pub face: String,
    pub turns: i32,
    pub axis: String,
    pub layer: i32,
    pub angle_deg: f32,
}

#[derive(Serialize, Deserialize)]
pub struct SolveResult {
    pub success: bool,
    pub error: Option<String>,
    pub moves: Vec<MoveStep>,
    pub notation_sequence: String,
    pub move_count: usize,
    pub solve_time_ms: f32,
}

#[derive(Serialize, Deserialize)]
pub struct ParityCheckResult {
    pub is_valid: bool,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub conflicting_piece: Option<String>,
    pub counts: [u8; 6], // U, R, F, D, L, B counts
}

#[derive(Serialize, Deserialize)]
pub struct ColorSample {
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub l: f32,
    pub a: f32,
    pub b_lab: f32,
    pub hex: String,
}

#[derive(Serialize, Deserialize)]
pub struct ClusteringResult {
    pub facelet_string: String,
    pub raw_samples: Vec<ColorSample>,
    pub assignments: Vec<usize>, // 0..5 cluster index for each of 54 stickers
}

/// Convert sRGB [0..255] to CIE-Lab
pub fn rgb_to_lab(r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    let to_linear = |c: f32| -> f32 {
        let v = (c / 255.0).clamp(0.0, 1.0);
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    let rl = to_linear(r);
    let gl = to_linear(g);
    let bl = to_linear(b);

    // Standard D65 illuminant
    let x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
    let y = (0.2126729 * rl + 0.7151522 * gl + 0.0721750 * bl) / 1.00000;
    let z = (0.0193339 * rl + 0.1191920 * gl + 0.9503041 * bl) / 1.08883;

    let f = |t: f32| -> f32 {
        let delta = 6.0 / 29.0;
        if t > delta * delta * delta {
            t.cbrt()
        } else {
            t / (3.0 * delta * delta) + 4.0 / 29.0
        }
    };

    let fx = f(x);
    let fy = f(y);
    let fz = f(z);

    let l = 116.0 * fy - 16.0;
    let a = 500.0 * (fx - fy);
    let b_lab = 200.0 * (fy - fz);

    (l, a, b_lab)
}

fn rgb_to_hex(r: f32, g: f32, b: f32) -> String {
    format!("#{:02x}{:02x}{:02x}", r.round() as u8, g.round() as u8, b.round() as u8)
}

/// Sample the central 40% of each 3x3 sticker from RGBA pixel data
#[wasm_bindgen]
pub fn sample_face_stickers(rgba: &[u8], width: u32, height: u32) -> Result<JsValue, JsValue> {
    if width == 0 || height == 0 || rgba.len() < (width * height * 4) as usize {
        return Err(JsValue::from_str("Invalid image buffer dimensions"));
    }

    let mut samples: Vec<ColorSample> = Vec::with_capacity(9);
    let w_cell = width as f32 / 3.0;
    let h_cell = height as f32 / 3.0;

    // Central 40% area: [0.3 * w_cell .. 0.7 * w_cell]
    for row in 0..3 {
        for col in 0..3 {
            let x_start = (col as f32 * w_cell + 0.30 * w_cell).round() as u32;
            let x_end = (col as f32 * w_cell + 0.70 * w_cell).round() as u32;
            let y_start = (row as f32 * h_cell + 0.30 * h_cell).round() as u32;
            let y_end = (row as f32 * h_cell + 0.70 * h_cell).round() as u32;

            let mut sum_r = 0.0f64;
            let mut sum_g = 0.0f64;
            let mut sum_b = 0.0f64;
            let mut count = 0u64;

            for y in y_start..y_end {
                for x in x_start..x_end {
                    let idx = ((y * width + x) * 4) as usize;
                    if idx + 2 < rgba.len() {
                        sum_r += rgba[idx] as f64;
                        sum_g += rgba[idx + 1] as f64;
                        sum_b += rgba[idx + 2] as f64;
                        count += 1;
                    }
                }
            }

            let (r, g, b) = if count > 0 {
                ((sum_r / count as f64) as f32, (sum_g / count as f64) as f32, (sum_b / count as f64) as f32)
            } else {
                (128.0, 128.0, 128.0)
            };

            let (l, a, b_lab) = rgb_to_lab(r, g, b);
            let hex = rgb_to_hex(r, g, b);
            samples.push(ColorSample { r, g, b, l, a, b_lab, hex });
        }
    }

    serde_wasm_bindgen::to_value(&samples).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Run K-Means (K=6) across 54 sticker samples seeded by the 6 face centers
/// Input: array of 54 RGB values [r0, g0, b0, r1, g1, b1, ...]
/// Face ordering: U (0..8), L (9..17), F (18..26), R (27..35), B (36..44), D (45..53)
#[wasm_bindgen]
pub fn cluster_cube_faces(raw_54_rgb: &[f32]) -> Result<JsValue, JsValue> {
    if raw_54_rgb.len() != 54 * 3 {
        return Err(JsValue::from_str("Expected exactly 162 floats (54 stickers * 3 RGB components)"));
    }

    let mut samples: Vec<ColorSample> = Vec::with_capacity(54);
    for i in 0..54 {
        let r = raw_54_rgb[i * 3];
        let g = raw_54_rgb[i * 3 + 1];
        let b = raw_54_rgb[i * 3 + 2];
        let (l, a, b_lab) = rgb_to_lab(r, g, b);
        let hex = rgb_to_hex(r, g, b);
        samples.push(ColorSample { r, g, b, l, a, b_lab, hex });
    }

    // Fixed centers:
    // Face 0 (U): sticker 4
    // Face 1 (L): sticker 13 (9 + 4)
    // Face 2 (F): sticker 22 (18 + 4)
    // Face 3 (R): sticker 31 (27 + 4)
    // Face 4 (B): sticker 40 (36 + 4)
    // Face 5 (D): sticker 49 (45 + 4)
    let center_indices = [4, 13, 22, 31, 40, 49];
    let mut centroids: Vec<(f32, f32, f32)> = center_indices.iter().map(|&idx| {
        (samples[idx].l, samples[idx].a, samples[idx].b_lab)
    }).collect();

    let mut assignments = vec![0usize; 54];
    // Center stickers are pinned to their respective cluster
    for (cluster_id, &c_idx) in center_indices.iter().enumerate() {
        assignments[c_idx] = cluster_id;
    }

    // Distance function in Lab space with slight chrominance weighting (isolating illumination)
    let dist_lab = |s: &ColorSample, c: &(f32, f32, f32)| -> f32 {
        let dl = s.l - c.0;
        let da = s.a - c.1;
        let db = s.b_lab - c.2;
        0.4 * dl * dl + da * da + db * db
    };

    // K-Means iterations
    for _iter in 0..20 {
        let mut changed = false;

        // Assign each non-center sticker to closest centroid
        for i in 0..54 {
            if center_indices.contains(&i) {
                continue;
            }
            let mut min_d = f32::MAX;
            let mut best_k = 0;
            for k in 0..6 {
                let d = dist_lab(&samples[i], &centroids[k]);
                if d < min_d {
                    min_d = d;
                    best_k = k;
                }
            }
            if assignments[i] != best_k {
                assignments[i] = best_k;
                changed = true;
            }
        }

        if !changed {
            break;
        }

        // Recompute centroids
        for k in 0..6 {
            let mut sum_l = 0.0f32;
            let mut sum_a = 0.0f32;
            let mut sum_b = 0.0f32;
            let mut count = 0usize;
            for i in 0..54 {
                if assignments[i] == k {
                    sum_l += samples[i].l;
                    sum_a += samples[i].a;
                    sum_b += samples[i].b_lab;
                    count += 1;
                }
            }
            if count > 0 {
                centroids[k] = (sum_l / count as f32, sum_a / count as f32, sum_b / count as f32);
            }
        }
    }

    // Mapping clusters to standard face characters:
    // Cluster 0 -> U
    // Cluster 1 -> L
    // Cluster 2 -> F
    // Cluster 3 -> R
    // Cluster 4 -> B
    // Cluster 5 -> D
    let cluster_chars = ['U', 'L', 'F', 'R', 'B', 'D'];

    // Map all 54 stickers to chars in capture sequence (U, L, F, R, B, D)
    let captured_chars: Vec<char> = assignments.iter().map(|&k| cluster_chars[k]).collect();

    // Map to Kociemba standard 54-char string: U, R, F, D, L, B
    let mut kociemba_chars = vec![' '; 54];
    for i in 0..9 {
        kociemba_chars[i] = captured_chars[i]; // U: 0..8
        kociemba_chars[9 + i] = captured_chars[27 + i]; // R: Face 3 (27..35)
        kociemba_chars[18 + i] = captured_chars[18 + i]; // F: Face 2 (18..26)
        kociemba_chars[27 + i] = captured_chars[45 + i]; // D: Face 5 (45..53)
        kociemba_chars[36 + i] = captured_chars[9 + i];  // L: Face 1 (9..17)
        kociemba_chars[45 + i] = captured_chars[36 + i]; // B: Face 4 (36..44)
    }

    let facelet_string: String = kociemba_chars.into_iter().collect();

    let result = ClusteringResult {
        facelet_string,
        raw_samples: samples,
        assignments,
    };

    serde_wasm_bindgen::to_value(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Parity validation and state integrity checker
#[wasm_bindgen]
pub fn verify_cube(facelet_string: &str) -> Result<JsValue, JsValue> {
    let result = verify_cube_internal(facelet_string);
    serde_wasm_bindgen::to_value(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

fn verify_cube_internal(facelet_string: &str) -> ParityCheckResult {
    let mut counts = [0u8; 6]; // U, R, F, D, L, B

    if facelet_string.len() != 54 {
        return ParityCheckResult {
            is_valid: false,
            error_code: Some("LENGTH_ERROR".into()),
            error_message: Some(format!("Invalid state: expected 54 facelets, got {}", facelet_string.len())),
            conflicting_piece: None,
            counts,
        };
    }

    for c in facelet_string.chars() {
        match c {
            'U' => counts[0] += 1,
            'R' => counts[1] += 1,
            'F' => counts[2] += 1,
            'D' => counts[3] += 1,
            'L' => counts[4] += 1,
            'B' => counts[5] += 1,
            _ => {
                return ParityCheckResult {
                    is_valid: false,
                    error_code: Some("INVALID_CHAR".into()),
                    error_message: Some(format!("Invalid sticker notation '{}'", c)),
                    conflicting_piece: None,
                    counts,
                };
            }
        }
    }

    // Check sticker counts: exactly 9 per color
    let color_names = ["White (U)", "Red (R)", "Green (F)", "Yellow (D)", "Orange (L)", "Blue (B)"];
    for i in 0..6 {
        if counts[i] != 9 {
            return ParityCheckResult {
                is_valid: false,
                error_code: Some("COUNT_MISMATCH".into()),
                error_message: Some(format!("Count mismatch: {} has {} stickers (must be exactly 9)", color_names[i], counts[i])),
                conflicting_piece: Some(color_names[i].into()),
                counts,
            };
        }
    }

    // Try parsing as FaceCube
    let face_cube = match FaceCube::try_from(facelet_string) {
        Ok(fc) => fc,
        Err(e) => {
            return ParityCheckResult {
                is_valid: false,
                error_code: Some("PARSE_ERROR".into()),
                error_message: Some(format!("Facelet parse error: {:?}", e)),
                conflicting_piece: None,
                counts,
            };
        }
    };

    // Try converting FaceCube to CubieCube (checks piece colors and uniqueness)
    let cubie_cube = match CubieCube::try_from(&face_cube) {
        Ok(cc) => cc,
        Err(e) => {
            let msg = format!("Invalid piece combination: {:?}", e);
            let piece = find_first_invalid_piece(facelet_string);
            return ParityCheckResult {
                is_valid: false,
                error_code: Some("PIECE_ERROR".into()),
                error_message: Some(msg),
                conflicting_piece: piece,
                counts,
            };
        }
    };

    // Check duplicate corners or edges
    if has_duplicates_slice(&cubie_cube.cp) {
        return ParityCheckResult {
            is_valid: false,
            error_code: Some("DUPLICATE_CORNER".into()),
            error_message: Some("Duplicate corner piece detected on cube net".into()),
            conflicting_piece: Some("Corner pieces".into()),
            counts,
        };
    }

    if has_duplicates_slice(&cubie_cube.ep) {
        return ParityCheckResult {
            is_valid: false,
            error_code: Some("DUPLICATE_EDGE".into()),
            error_message: Some("Duplicate edge piece detected on cube net".into()),
            conflicting_piece: Some("Edge pieces".into()),
            counts,
        };
    }

    // Corner twist parity: sum mod 3 == 0
    let c_twist = cubie_cube.count_corner_twist();
    if c_twist % 3 != 0 {
        return ParityCheckResult {
            is_valid: false,
            error_code: Some("CORNER_TWIST_PARITY".into()),
            error_message: Some("Corner twist parity error: sum mod 3 != 0 (a corner is twisted)".into()),
            conflicting_piece: Some("Twisted corner".into()),
            counts,
        };
    }

    // Edge flip parity: sum mod 2 == 0
    let e_twist = cubie_cube.count_edge_twist();
    if e_twist % 2 != 0 {
        return ParityCheckResult {
            is_valid: false,
            error_code: Some("EDGE_FLIP_PARITY".into()),
            error_message: Some("Edge flip parity error: sum mod 2 != 0 (an edge is flipped)".into()),
            conflicting_piece: Some("Flipped edge".into()),
            counts,
        };
    }

    // Permutation parity: corner parity == edge parity
    let c_perm = cubie_cube.count_corner_perm();
    let e_perm = cubie_cube.count_edge_perm();
    if (c_perm % 2) != (e_perm % 2) {
        return ParityCheckResult {
            is_valid: false,
            error_code: Some("PERMUTATION_PARITY".into()),
            error_message: Some("Permutation parity error: two pieces are swapped".into()),
            conflicting_piece: Some("Permutation parity".into()),
            counts,
        };
    }

    ParityCheckResult {
        is_valid: true,
        error_code: None,
        error_message: None,
        conflicting_piece: None,
        counts,
    }
}

fn has_duplicates_slice<T: PartialEq>(slice: &[T]) -> bool {
    for i in 0..slice.len() {
        for j in (i + 1)..slice.len() {
            if slice[i] == slice[j] {
                return true;
            }
        }
    }
    false
}

fn find_first_invalid_piece(facelet_string: &str) -> Option<String> {
    // Check for obvious opposite color pairs on edges
    let chars: Vec<char> = facelet_string.chars().collect();
    if chars.len() != 54 {
        return None;
    }

    let is_opposite = |c1: char, c2: char| -> bool {
        match (c1, c2) {
            ('U', 'D') | ('D', 'U') => true,
            ('L', 'R') | ('R', 'L') => true,
            ('F', 'B') | ('B', 'F') => true,
            _ => false,
        }
    };

    // Standard edges in Kociemba notation:
    // UR: U6 (5), R2 (10)
    // UF: U8 (7), F2 (19)
    // UL: U4 (3), L2 (37)
    // UB: U2 (1), B2 (46)
    // DR: D6 (32), R8 (16)
    // DF: D2 (28), F8 (25)
    // DL: D4 (30), L8 (43)
    // DB: D8 (34), B8 (52)
    // FR: F6 (23), R4 (12)
    // FL: F4 (21), L6 (41)
    // BL: B6 (50), L4 (39)
    // BR: B4 (48), R6 (14)
    let edges = [
        ("UR", 5, 10), ("UF", 7, 19), ("UL", 3, 37), ("UB", 1, 46),
        ("DR", 32, 16), ("DF", 28, 25), ("DL", 30, 43), ("DB", 34, 52),
        ("FR", 23, 12), ("FL", 21, 41), ("BL", 50, 39), ("BR", 48, 14),
    ];

    for &(name, idx1, idx2) in &edges {
        let c1 = chars[idx1];
        let c2 = chars[idx2];
        if c1 == c2 {
            return Some(format!("Edge {} has identical colors ({})", name, c1));
        }
        if is_opposite(c1, c2) {
            return Some(format!("Edge {} has conflicting opposite colors ({} & {})", name, c1, c2));
        }
    }

    Some("Unmatched piece on cube net".into())
}

fn move_to_step(m: Move) -> MoveStep {
    match m {
        Move::U => MoveStep {
            notation: "U".into(),
            name: "Up 90° Clockwise".into(),
            face: "U".into(),
            turns: 1,
            axis: "y".into(),
            layer: 1,
            angle_deg: -90.0,
        },
        Move::U2 => MoveStep {
            notation: "U2".into(),
            name: "Up 180° Half Turn".into(),
            face: "U".into(),
            turns: 2,
            axis: "y".into(),
            layer: 1,
            angle_deg: -180.0,
        },
        Move::U3 => MoveStep {
            notation: "U'".into(),
            name: "Up 90° Counter-Clockwise".into(),
            face: "U".into(),
            turns: -1,
            axis: "y".into(),
            layer: 1,
            angle_deg: 90.0,
        },
        Move::D => MoveStep {
            notation: "D".into(),
            name: "Down 90° Clockwise".into(),
            face: "D".into(),
            turns: 1,
            axis: "y".into(),
            layer: -1,
            angle_deg: 90.0,
        },
        Move::D2 => MoveStep {
            notation: "D2".into(),
            name: "Down 180° Half Turn".into(),
            face: "D".into(),
            turns: 2,
            axis: "y".into(),
            layer: -1,
            angle_deg: 180.0,
        },
        Move::D3 => MoveStep {
            notation: "D'".into(),
            name: "Down 90° Counter-Clockwise".into(),
            face: "D".into(),
            turns: -1,
            axis: "y".into(),
            layer: -1,
            angle_deg: -90.0,
        },
        Move::R => MoveStep {
            notation: "R".into(),
            name: "Right 90° Clockwise".into(),
            face: "R".into(),
            turns: 1,
            axis: "x".into(),
            layer: 1,
            angle_deg: -90.0,
        },
        Move::R2 => MoveStep {
            notation: "R2".into(),
            name: "Right 180° Half Turn".into(),
            face: "R".into(),
            turns: 2,
            axis: "x".into(),
            layer: 1,
            angle_deg: -180.0,
        },
        Move::R3 => MoveStep {
            notation: "R'".into(),
            name: "Right 90° Counter-Clockwise".into(),
            face: "R".into(),
            turns: -1,
            axis: "x".into(),
            layer: 1,
            angle_deg: 90.0,
        },
        Move::L => MoveStep {
            notation: "L".into(),
            name: "Left 90° Clockwise".into(),
            face: "L".into(),
            turns: 1,
            axis: "x".into(),
            layer: -1,
            angle_deg: 90.0,
        },
        Move::L2 => MoveStep {
            notation: "L2".into(),
            name: "Left 180° Half Turn".into(),
            face: "L".into(),
            turns: 2,
            axis: "x".into(),
            layer: -1,
            angle_deg: 180.0,
        },
        Move::L3 => MoveStep {
            notation: "L'".into(),
            name: "Left 90° Counter-Clockwise".into(),
            face: "L".into(),
            turns: -1,
            axis: "x".into(),
            layer: -1,
            angle_deg: -90.0,
        },
        Move::F => MoveStep {
            notation: "F".into(),
            name: "Front 90° Clockwise".into(),
            face: "F".into(),
            turns: 1,
            axis: "z".into(),
            layer: 1,
            angle_deg: -90.0,
        },
        Move::F2 => MoveStep {
            notation: "F2".into(),
            name: "Front 180° Half Turn".into(),
            face: "F".into(),
            turns: 2,
            axis: "z".into(),
            layer: 1,
            angle_deg: -180.0,
        },
        Move::F3 => MoveStep {
            notation: "F'".into(),
            name: "Front 90° Counter-Clockwise".into(),
            face: "F".into(),
            turns: -1,
            axis: "z".into(),
            layer: 1,
            angle_deg: 90.0,
        },
        Move::B => MoveStep {
            notation: "B".into(),
            name: "Back 90° Clockwise".into(),
            face: "B".into(),
            turns: 1,
            axis: "z".into(),
            layer: -1,
            angle_deg: 90.0,
        },
        Move::B2 => MoveStep {
            notation: "B2".into(),
            name: "Back 180° Half Turn".into(),
            face: "B".into(),
            turns: 2,
            axis: "z".into(),
            layer: -1,
            angle_deg: 180.0,
        },
        Move::B3 => MoveStep {
            notation: "B'".into(),
            name: "Back 90° Counter-Clockwise".into(),
            face: "B".into(),
            turns: -1,
            axis: "z".into(),
            layer: -1,
            angle_deg: -90.0,
        },
    }
}

/// Instant solver engine executing Kociemba Two-Phase search inside WASM
#[wasm_bindgen]
pub fn solve_cube(facelet_string: &str) -> Result<JsValue, JsValue> {
    let parity = verify_cube_internal(facelet_string);
    if !parity.is_valid {
        let err_msg = parity.error_message.unwrap_or_else(|| "Invalid cube state".into());
        let res = SolveResult {
            success: false,
            error: Some(err_msg),
            moves: vec![],
            notation_sequence: "".into(),
            move_count: 0,
            solve_time_ms: 0.0,
        };
        return serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()));
    }

    let face_cube = FaceCube::try_from(facelet_string).map_err(|e| JsValue::from_str(&format!("{:?}", e)))?;
    let cubie_cube = CubieCube::try_from(&face_cube).map_err(|e| JsValue::from_str(&format!("{:?}", e)))?;

    // Check if already solved
    if cubie_cube == CubieCube::default() {
        let res = SolveResult {
            success: true,
            error: None,
            moves: vec![],
            notation_sequence: "".into(),
            move_count: 0,
            solve_time_ms: 0.0,
        };
        return serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()));
    }

    let table = get_data_table();
    let mut solver = Solver::new(table, 24, None);

    #[cfg(target_arch = "wasm32")]
    let t0 = wasmtimer::std::Instant::now();
    #[cfg(not(target_arch = "wasm32"))]
    let t0 = std::time::Instant::now();

    let solution_opt = solver.solve(cubie_cube);
    let elapsed = t0.elapsed().as_secs_f32() * 1000.0;

    match solution_opt {
        Some(sol) => {
            let mut steps: Vec<MoveStep> = Vec::new();
            let mut not_seq: Vec<String> = Vec::new();

            for &m in sol.phase1.iter().chain(sol.phase2.iter()) {
                let step = move_to_step(m);
                not_seq.push(step.notation.clone());
                steps.push(step);
            }

            let res = SolveResult {
                success: true,
                error: None,
                notation_sequence: not_seq.join(" "),
                move_count: steps.len(),
                moves: steps,
                solve_time_ms: elapsed,
            };
            serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
        }
        None => {
            let res = SolveResult {
                success: false,
                error: Some("Solver timed out or no solution within 24 moves".into()),
                moves: vec![],
                notation_sequence: "".into(),
                move_count: 0,
                solve_time_ms: elapsed,
            };
            serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
        }
    }
}

/// Simple fast deterministic/seeded PRNG (XorShift64)
struct XorShift64(u64);
impl XorShift64 {
    fn new(mut seed: u64) -> Self {
        if seed == 0 {
            seed = 0x853c49e6748fea9b;
        }
        Self(seed)
    }
    fn next_usize(&mut self, max: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 as usize) % max
    }
}

/// Generate a random scramble and return the 54-char Kociemba facelet string and scramble moves
#[wasm_bindgen]
pub fn generate_scramble(num_moves: Option<u8>, seed: Option<f64>) -> Result<JsValue, JsValue> {
    let n = num_moves.unwrap_or(20);
    let all_moves = [
        Move::U, Move::U2, Move::U3,
        Move::D, Move::D2, Move::D3,
        Move::R, Move::R2, Move::R3,
        Move::L, Move::L2, Move::L3,
        Move::F, Move::F2, Move::F3,
        Move::B, Move::B2, Move::B3,
    ];

    let seed_val = seed.map(|s| s as u64).unwrap_or(123456789);
    let mut rng = XorShift64::new(seed_val);

    let mut scramble_moves: Vec<Move> = Vec::with_capacity(n as usize);
    let mut last_face = "";

    while scramble_moves.len() < (n as usize) {
        let idx = rng.next_usize(all_moves.len());
        let m = all_moves[idx];
        let face = match m {
            Move::U | Move::U2 | Move::U3 => "U",
            Move::D | Move::D2 | Move::D3 => "D",
            Move::R | Move::R2 | Move::R3 => "R",
            Move::L | Move::L2 | Move::L3 => "L",
            Move::F | Move::F2 | Move::F3 => "F",
            Move::B | Move::B2 | Move::B3 => "B",
        };
        if face == last_face {
            continue;
        }
        last_face = face;
        scramble_moves.push(m);
    }

    let mut cube = CubieCube::default();
    cube = cube.apply_moves(&scramble_moves);
    let face_cube = FaceCube::try_from(&cube).map_err(|e| JsValue::from_str(&format!("{:?}", e)))?;
    let facelet_string = face_cube.to_string();

    let move_strings: Vec<String> = scramble_moves.iter().map(|m| move_to_step(*m).notation).collect();

    #[derive(Serialize)]
    struct ScrambleResult {
        scramble_string: String,
        facelet_string: String,
        moves: Vec<String>,
    }

    let res = ScrambleResult {
        scramble_string: move_strings.join(" "),
        facelet_string,
        moves: move_strings,
    };

    serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_verification() {
        let solved = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
        let res = verify_cube_internal(solved);
        assert!(res.is_valid);

        // Test count mismatch
        let mut corrupted = solved.to_string();
        corrupted.replace_range(0..1, "R"); // replace U with R
        let res2 = verify_cube_internal(&corrupted);
        assert!(!res2.is_valid);
        assert_eq!(res2.error_code.unwrap(), "COUNT_MISMATCH");
    }

    #[test]
    fn test_solve() {
        let solved = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
        let res = verify_cube_internal(solved);
        assert!(res.is_valid);

        // Scrambled cube
        let scramble = vec![Move::R, Move::U, Move::R3, Move::U3];
        let cube = CubieCube::default().apply_moves(&scramble);
        let fc = FaceCube::try_from(&cube).unwrap();
        let face_str = fc.to_string();

        let v = verify_cube_internal(&face_str);
        assert!(v.is_valid);
    }
}

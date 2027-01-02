//! Rebuild a display mesh from a standalone Revit family.
//!
//! The project reader in rvt-rs draws saved instance meshes. Older family
//! files store the solid as sketch curves and extrusion offsets, or as a
//! conceptual form's control points. This crate reads those records with
//! rvt-rs (Apache-2.0) and tessellates the solids the file actually holds.

use rvt::research::graph_value::Fv;
use rvt::research::native_form_geometry::{self as nfg, Curve, ExtrusionSolid, FormDocument};
use rvt::research::native_parameters::{decode_graph_with_limits, GraphLimits, ObjectGraph};
use rvt::research::symbol_graphics::{self, Transform};
use rvt::RevitFile;
use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;

const LIMITS: GraphLimits = GraphLimits {
    max_values: 2_000_000,
    max_objects: 500_000,
    max_depth: 128,
};

#[wasm_bindgen]
pub struct FamilyMesh {
    positions: Vec<f32>,
    indices: Vec<u32>,
    /// Linear RGB per vertex. Empty when the file did not save a material colour.
    colors: Vec<f32>,
}

#[wasm_bindgen]
impl FamilyMesh {
    #[wasm_bindgen(getter)]
    pub fn positions(&self) -> Vec<f32> {
        self.positions.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn indices(&self) -> Vec<u32> {
        self.indices.clone()
    }

    #[wasm_bindgen(getter, js_name = triangleCount)]
    pub fn triangle_count(&self) -> u32 {
        (self.indices.len() / 3) as u32
    }

    #[wasm_bindgen(getter)]
    pub fn colors(&self) -> Vec<f32> {
        self.colors.clone()
    }
}

/// Read family bytes and return a triangle mesh, or nothing when the file
/// holds no solid this reader can rebuild.
#[wasm_bindgen(js_name = familyMesh)]
pub fn family_mesh(bytes: &[u8]) -> Option<FamilyMesh> {
    let mesh = rebuild(bytes).ok()?;
    if mesh.indices.len() < 3 {
        return None;
    }
    Some(mesh)
}

fn rebuild(bytes: &[u8]) -> Result<FamilyMesh, String> {
    let mut file = RevitFile::open_bytes(bytes.to_vec()).map_err(|error| error.to_string())?;
    // Projects and templates are not family documents. A missing PartAtom
    // means this reader should leave the file to the project path.
    if file.part_atom().is_err() {
        return Err("not a family document".into());
    }
    let document = nfg::open(&mut file).map_err(|error| error.to_string())?;
    let mut forms = FormDocument::default();
    let mut form_points = Vec::new();
    nfg::walk(&mut file, &document, &[101, 102, 103], |entry| {
        let class = entry.class.unwrap_or("");
        if matches!(
            class,
            "ExtrusionElem" | "CurveElem" | "SketchPlane" | "VarSketch" | "FormElem"
        ) {
            if let Ok(graph) = decode_graph_with_limits(entry.body, &document.registry, &LIMITS) {
                if class == "FormElem" {
                    form_points.extend(form_control_points(&graph));
                }
                forms.insert(entry.id, graph);
            }
        }
        Ok(())
    })
    .map_err(|error| error.to_string())?;

    let mut positions = Vec::new();
    let mut indices = Vec::new();
    let mut colors = Vec::new();
    for id in forms.extrusion_ids() {
        let Ok(extrusion) = forms.extrusion(id) else {
            continue;
        };
        if extrusion.cutting || extrusion.visible == Some(0) {
            continue;
        }
        let Ok(solid) = extrusion.default_solid() else {
            continue;
        };
        tessellate_extrusion(&solid, &mut positions, &mut indices);
    }
    if indices.is_empty() {
        tessellate_instances(&mut file, &document, &mut positions, &mut indices, &mut colors)?;
    }
    if indices.is_empty() {
        tessellate_form(&form_points, &mut positions, &mut indices);
    }
    if colors.len() != positions.len() {
        colors.clear();
    }
    Ok(FamilyMesh {
        positions,
        indices,
        colors,
    })
}

/// Place each family instance whose symbol saved a solid. The host family
/// `bricks.rfa` stores four such instances, each with its own length and
/// direction. Nested profile instances have no solid and are left out.
fn tessellate_instances(
    file: &mut RevitFile,
    document: &nfg::Document,
    positions: &mut Vec<f32>,
    indices: &mut Vec<u32>,
    colors: &mut Vec<f32>,
) -> Result<(), String> {
    let mut graphs = BTreeMap::<u64, ObjectGraph>::new();
    let mut instances = Vec::new();
    let mut materials = BTreeMap::<u64, [f32; 3]>::new();
    nfg::walk(file, document, &[102, 103], |entry| {
        if entry.class == Some("GElement") {
            if let Ok(graph) = decode_graph_with_limits(entry.body, &document.registry, &LIMITS) {
                graphs.insert(entry.id, graph);
            }
        }
        if entry.class == Some("FamilyInstance") {
            instances.push(entry.id);
        }
        if entry.class == Some("MaterialElem") {
            if let Ok(graph) = decode_graph_with_limits(entry.body, &document.registry, &LIMITS) {
                if let Some(color) = material_color(&graph) {
                    materials.insert(entry.id, color);
                }
            }
        }
        Ok(())
    })
    .map_err(|error| error.to_string())?;
    for id in instances {
        let Some(graph) = graphs.get(&id) else {
            continue;
        };
        let Some((symbol, transform)) = symbol_graphics::instance_symbol(graph) else {
            continue;
        };
        let Some(symbol_graph) = graphs.get(&symbol) else {
            continue;
        };
        let graphic = symbol_graphics::decode(symbol_graph);
        if graphic.triangles.is_empty() {
            continue;
        }
        let color = symbol_color(symbol_graph, &materials).unwrap_or([0.77, 0.82, 0.78]);
        let base = (positions.len() / 3) as u32;
        for vertex in &graphic.vertices {
            let world = apply_transform(&transform, *vertex);
            positions.extend(world.iter().map(|value| *value as f32));
            colors.extend(color);
        }
        for triangle in &graphic.triangles {
            indices.extend([base + triangle[0], base + triangle[1], base + triangle[2]]);
        }
    }
    Ok(())
}

fn material_color(graph: &ObjectGraph) -> Option<[f32; 3]> {
    let material = graph.objects.iter().find(|object| object.class_name == "Material")?;
    let packed = material
        .fields
        .get("m_color")
        .and_then(|value| value.as_u64().or_else(|| value.as_i64().and_then(|n| u64::try_from(n).ok())))?;
    let [red, green, blue, 0] = (packed as u32).to_le_bytes() else {
        return None;
    };
    Some([
        f32::from(red) / 255.0,
        f32::from(green) / 255.0,
        f32::from(blue) / 255.0,
    ])
}

fn symbol_color(graph: &ObjectGraph, materials: &BTreeMap<u64, [f32; 3]>) -> Option<[f32; 3]> {
    for object in &graph.objects {
        if object.class_name != "Face" {
            continue;
        }
        let Some(style) = element_id(object.fields.get("m_renderStyleId")?) else {
            continue;
        };
        if let Some(color) = materials.get(&style) {
            return Some(*color);
        }
    }
    None
}

fn element_id(value: &Fv) -> Option<u64> {
    let raw = value
        .get("m_id")
        .and_then(|inner| {
            inner
                .get("m_id")
                .and_then(Fv::as_i64)
                .or_else(|| inner.get("m_id64").and_then(Fv::as_i64))
                .or_else(|| inner.get("m_id").and_then(Fv::as_u64).map(|n| n as i64))
                .or_else(|| inner.get("m_id64").and_then(Fv::as_u64).map(|n| n as i64))
        })
        .or_else(|| value.as_i64())
        .or_else(|| value.as_u64().map(|n| n as i64))?;
    u64::try_from(raw).ok()
}

fn apply_transform(transform: &Transform, point: [f64; 3]) -> [f64; 3] {
    [
        transform[0][0] * point[0] + transform[0][1] * point[1] + transform[0][2] * point[2] + transform[0][3],
        transform[1][0] * point[0] + transform[1][1] * point[1] + transform[1][2] * point[2] + transform[1][3],
        transform[2][0] * point[0] + transform[2][1] * point[1] + transform[2][2] * point[2] + transform[2][3],
    ]
}

fn form_control_points(graph: &rvt::research::native_parameters::ObjectGraph) -> Vec<[f64; 3]> {
    let mut points = Vec::new();
    for object in &graph.objects {
        if object.class_name != "GPoint" {
            continue;
        }
        let Some(fields) = object.fields.as_object() else {
            continue;
        };
        let Some(coord) = fields.get("m_coord").and_then(Fv::as_array) else {
            continue;
        };
        if coord.len() < 3 {
            continue;
        }
        let (Some(x), Some(y), Some(z)) = (coord[0].as_f64(), coord[1].as_f64(), coord[2].as_f64()) else {
            continue;
        };
        if [x, y, z].iter().all(|value| value.is_finite()) {
            points.push([x, y, z]);
        }
    }
    points
}

fn sample_curve(curve: &Curve) -> Vec<[f64; 2]> {
    let steps = match curve {
        Curve::Line { .. } => 1,
        Curve::Arc { start, end, .. } | Curve::Ellipse { start, end, .. } => {
            (((end - start).abs() / 0.25).ceil() as usize).clamp(6, 48)
        }
    };
    (0..steps)
        .map(|step| curve.point_at(step as f64 / steps as f64))
        .collect()
}

fn loop_points(curves: &[Curve]) -> Vec<[f64; 2]> {
    let mut points = Vec::new();
    for curve in curves {
        points.extend(sample_curve(curve));
    }
    if points.len() > 1 {
        let first = points[0];
        let last = points[points.len() - 1];
        if (first[0] - last[0]).hypot(first[1] - last[1]) < 1e-8 {
            points.pop();
        }
    }
    points
}

fn signed_area(points: &[[f64; 2]]) -> f64 {
    let mut area = 0.0;
    for index in 0..points.len() {
        let next = points[(index + 1) % points.len()];
        area += points[index][0] * next[1] - next[0] * points[index][1];
    }
    area * 0.5
}

fn inside(points: &[[f64; 2]], point: [f64; 2]) -> bool {
    if points.len() < 3 {
        return false;
    }
    let mut hit = false;
    let mut previous = points[points.len() - 1];
    for &current in points {
        if (current[1] > point[1]) != (previous[1] > point[1])
            && point[0]
                < (previous[0] - current[0]) * (point[1] - current[1]) / (previous[1] - current[1])
                    + current[0]
        {
            hit = !hit;
        }
        previous = current;
    }
    hit
}

fn push_point(positions: &mut Vec<f32>, point: [f64; 3]) {
    positions.extend(point.iter().map(|value| *value as f32));
}

fn add_tri(indices: &mut Vec<u32>, a: u32, b: u32, c: u32) {
    indices.extend([a, b, c]);
}

fn tessellate_extrusion(solid: &ExtrusionSolid, positions: &mut Vec<f32>, indices: &mut Vec<u32>) {
    let loops: Vec<Vec<[f64; 2]>> = solid
        .profile
        .loops
        .iter()
        .map(|loop_| loop_points(&loop_.curves))
        .filter(|points| points.len() >= 3 && signed_area(points).abs() > 1e-8)
        .collect();
    let mut depth = vec![0usize; loops.len()];
    for (i, points) in loops.iter().enumerate() {
        for (j, other) in loops.iter().enumerate() {
            if i != j && inside(other, points[0]) {
                depth[i] += 1;
            }
        }
    }
    for (index, points) in loops.iter().enumerate() {
        if depth[index] % 2 == 1 {
            continue;
        }
        let mut ring = points.clone();
        if signed_area(&ring) < 0.0 {
            ring.reverse();
        }
        let base = (positions.len() / 3) as u32;
        let count = ring.len() as u32;
        for point in &ring {
            push_point(positions, solid.world(*point, solid.low));
        }
        for point in &ring {
            push_point(positions, solid.world(*point, solid.high));
        }
        for i in 1..count - 1 {
            add_tri(indices, base, base + i, base + i + 1);
            add_tri(indices, base + count, base + count + i + 1, base + count + i);
        }
        for i in 0..count {
            let next = (i + 1) % count;
            add_tri(indices, base + i, base + next, base + count + next);
            add_tri(indices, base + i, base + count + next, base + count + i);
        }
    }
}

fn tessellate_form(points: &[[f64; 3]], positions: &mut Vec<f32>, indices: &mut Vec<u32>) {
    if points.len() < 8 {
        return;
    }
    let (start, end) = if points.len() >= 10 {
        (points[0], points[1])
    } else {
        let mut low = points[0];
        let mut high = points[0];
        for point in points {
            if point[1] < low[1] {
                low = *point;
            }
            if point[1] > high[1] {
                high = *point;
            }
        }
        (low, high)
    };
    let mut start_ring = Vec::new();
    let mut end_ring = Vec::new();
    for point in points {
        if same_point(*point, start) || same_point(*point, end) {
            continue;
        }
        if distance(*point, start) <= distance(*point, end) {
            start_ring.push(*point);
        } else {
            end_ring.push(*point);
        }
    }
    if start_ring.len() < 3 || start_ring.len() != end_ring.len() {
        return;
    }
    order_ring(&mut start_ring, start, end);
    order_ring(&mut end_ring, start, end);
    align_rings(&start_ring, &mut end_ring);
    let base = (positions.len() / 3) as u32;
    let count = start_ring.len() as u32;
    for point in &start_ring {
        push_point(positions, *point);
    }
    for point in &end_ring {
        push_point(positions, *point);
    }
    for i in 1..count - 1 {
        add_tri(indices, base, base + i + 1, base + i);
        add_tri(indices, base + count, base + count + i, base + count + i + 1);
    }
    for i in 0..count {
        let next = (i + 1) % count;
        add_tri(indices, base + i, base + count + i, base + count + next);
        add_tri(indices, base + i, base + count + next, base + next);
    }
}

fn same_point(a: [f64; 3], b: [f64; 3]) -> bool {
    distance(a, b) < 1e-6
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

fn order_ring(ring: &mut [[f64; 3]], start: [f64; 3], end: [f64; 3]) {
    let axis = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
    let center = centroid(ring);
    let helper = if axis[2].abs() < 0.9 {
        [0.0, 0.0, 1.0]
    } else {
        [1.0, 0.0, 0.0]
    };
    let u = normalize(cross(axis, helper));
    let v = normalize(cross(axis, u));
    ring.sort_by(|left, right| {
        let angle = |point: &[f64; 3]| {
            let d = [point[0] - center[0], point[1] - center[1], point[2] - center[2]];
            dot(d, v).atan2(dot(d, u))
        };
        angle(left).partial_cmp(&angle(right)).unwrap_or(std::cmp::Ordering::Equal)
    });
}

fn align_rings(start: &[[f64; 3]], end: &mut [[f64; 3]]) {
    if start.is_empty() || start.len() != end.len() {
        return;
    }
    let mut best = 0usize;
    let mut best_score = f64::INFINITY;
    let mut reversed = end.to_vec();
    reversed.reverse();
    for candidate in [end.to_vec(), reversed] {
        for shift in 0..candidate.len() {
            let mut score = 0.0;
            for index in 0..start.len() {
                score += distance(start[index], candidate[(index + shift) % candidate.len()]);
            }
            if score < best_score {
                best_score = score;
                best = shift;
                end.copy_from_slice(&candidate);
            }
        }
    }
    end.rotate_left(best);
}

fn centroid(points: &[[f64; 3]]) -> [f64; 3] {
    let mut sum = [0.0; 3];
    for point in points {
        sum[0] += point[0];
        sum[1] += point[1];
        sum[2] += point[2];
    }
    let n = points.len() as f64;
    [sum[0] / n, sum[1] / n, sum[2] / n]
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn normalize(v: [f64; 3]) -> [f64; 3] {
    let length = dot(v, v).sqrt();
    if length < 1e-12 {
        [1.0, 0.0, 0.0]
    } else {
        [v[0] / length, v[1] / length, v[2] / length]
    }
}

"""
scripts/blender/lod_meshlets.py — Generate LOD0/LOD1/LOD2 + meshlet-ready export.
- LOD0: original geometry (<=80k tris for hero cars)
- LOD1: decimated to ~25k tris
- LOD2: decimated to ~8k tris
- UV unwrap all LODs (if not already unwrapped)
- Export each LOD as separate GLB

Usage:
    blender -b --python lod_meshlets.py -- input.glb output_dir/ [--tri_lod0 80000 --tri_lod1 25000 --tri_lod2 8000]
"""

import bpy
import sys
import os

def parse_args():
    args = sys.argv
    if "--" in args:
        idx = args.index("--") + 1
        return args[idx:]
    return []

def count_tris(obj) -> int:
    bm = obj.data
    return sum(len(p.vertices) - 2 for p in bm.polygons)

def decimate(obj, target_tris: int):
    """Decimate object to target triangle count."""
    current = count_tris(obj)
    if current <= target_tris:
        return
    ratio = target_tris / current
    mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
    mod.ratio = max(0.01, min(1.0, ratio))
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

def ensure_uv(obj):
    """Ensure mesh has UV map."""
    if not obj.data.uv_layers:
        bpy.context.view_layer.objects.active = obj
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)

def generate_lods(input_path: str, output_dir: str, tri_lod0=80000, tri_lod1=25000, tri_lod2=8000):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(input_path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=input_path)
    else:
        raise ValueError(f"Unsupported: {ext}")

    os.makedirs(output_dir, exist_ok=True)

    base_name = os.path.splitext(os.path.basename(input_path))[0]

    # LOD0: original
    lod0_path = os.path.join(output_dir, f"{base_name}_lod0.glb")
    bpy.ops.export_scene.gltf(filepath=lod0_path, export_format="GLB")
    print(f"LOD0: {lod0_path}")

    # LOD1: decimated copy
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            obj.select_set(True)
    bpy.ops.object.duplicate()
    for obj in bpy.context.selected_objects:
        if obj.type == "MESH":
            decimate(obj, tri_lod1)
            ensure_uv(obj)
    lod1_path = os.path.join(output_dir, f"{base_name}_lod1.glb")
    bpy.ops.export_scene.gltf(filepath=lod1_path, export_format="GLB")
    print(f"LOD1: {lod1_path}")

    # LOD2: more decimated copy
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and obj.name.startswith(f"{base_name}_lod1"):
            obj.select_set(True)
    # Select all current mesh objects (the LOD1 duplicates)
    bpy.ops.object.select_all(action="DESELECT")
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # The last set of duplicates are LOD1; duplicate them for LOD2
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.duplicate()
    for obj in bpy.context.selected_objects:
        if obj.type == "MESH":
            decimate(obj, tri_lod2)
            ensure_uv(obj)
    lod2_path = os.path.join(output_dir, f"{base_name}_lod2.glb")
    bpy.ops.export_scene.gltf(filepath=lod2_path, export_format="GLB")
    print(f"LOD2: {lod2_path}")

if __name__ == "__main__":
    args = parse_args()
    if len(args) < 2:
        print("Usage: blender -b --python lod_meshlets.py -- input.glb output_dir/ [--tri_lod0 N]")
        sys.exit(1)

    input_path = args[0]
    output_dir = args[1]

    tri_lod0, tri_lod1, tri_lod2 = 80000, 25000, 8000
    if "--tri_lod0" in args:
        tri_lod0 = int(args[args.index("--tri_lod0") + 1])
    if "--tri_lod1" in args:
        tri_lod1 = int(args[args.index("--tri_lod1") + 1])
    if "--tri_lod2" in args:
        tri_lod2 = int(args[args.index("--tri_lod2") + 1])

    generate_lods(input_path, output_dir, tri_lod0, tri_lod1, tri_lod2)

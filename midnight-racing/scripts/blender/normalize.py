"""
scripts/blender/normalize.py — Normalize a GLB/FBX/OBJ for game engine import.
- Scale to meters (if units are wrong)
- Center origin at ground plane (z=0)
- Apply all transforms
- Merge duplicate materials
- Remove unused data blocks

Usage:
    blender -b --python normalize.py -- input.glb output.glb [--scale 1.0]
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

def normalize(input_path: str, output_path: str, scale_factor: float = 1.0):
    # Clear scene
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Import
    ext = os.path.splitext(input_path)[1].lower()
    if ext == ".glb" or ext == ".gltf":
        bpy.ops.import_scene.gltf(filepath=input_path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=input_path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=input_path)
    else:
        raise ValueError(f"Unsupported format: {ext}")

    # Select all imported objects
    bpy.ops.object.select_all(action="SELECT")

    # Apply scale
    if scale_factor != 1.0:
        bpy.ops.transform.resize(value=(scale_factor, scale_factor, scale_factor))

    # Apply all transforms
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Center origin at ground plane
    # Compute bounding box
    bbox_min = [float("inf")] * 3
    bbox_max = [float("-inf")] * 3
    for obj in bpy.context.selected_objects:
        if obj.type == "MESH":
            for corner in obj.bound_box:
                world_corner = obj.matrix_world @ bpy.mathutils.Vector(corner)
                for i in range(3):
                    bbox_min[i] = min(bbox_min[i], world_corner[i])
                    bbox_max[i] = max(bbox_max[i], world_corner[i])

    # Center X/Y, set Z to ground (bbox_min[2])
    center_x = (bbox_min[0] + bbox_max[0]) / 2
    center_y = (bbox_min[1] + bbox_max[1]) / 2
    ground_z = bbox_min[2]

    for obj in bpy.context.selected_objects:
        obj.location.x -= center_x
        obj.location.y -= center_y
        obj.location.z -= ground_z

    bpy.ops.object.transform_apply(location=True)

    # Merge duplicate materials
    material_map = {}
    for obj in bpy.context.selected_objects:
        if obj.type == "MESH":
            for slot in obj.material_slots:
                if slot.material:
                    name = slot.material.name
                    if name in material_map:
                        slot.material = material_map[name]
                    else:
                        material_map[name] = slot.material

    # Remove unused data blocks
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

    # Export
    out_ext = os.path.splitext(output_path)[1].lower()
    if out_ext == ".glb":
        bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB")
    elif out_ext == ".gltf":
        bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLTF_SEPARATE")
    elif out_ext == ".fbx":
        bpy.ops.export_scene.fbx(filepath=output_path)
    else:
        raise ValueError(f"Unsupported output format: {out_ext}")

    print(f"Normalized: {input_path} -> {output_path} (scale={scale_factor})")

if __name__ == "__main__":
    args = parse_args()
    if len(args) < 2:
        print("Usage: blender -b --python normalize.py -- input.glb output.glb [--scale 1.0]")
        sys.exit(1)

    input_path = args[0]
    output_path = args[1]
    scale = 1.0
    if "--scale" in args:
        idx = args.index("--scale")
        scale = float(args[idx + 1])

    normalize(input_path, output_path, scale)

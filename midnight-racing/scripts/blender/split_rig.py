"""
scripts/blender/split_rig.py — Split a car mesh into logical collections for rigging.
- body: main chassis, doors, hood, trunk, roof
- wheels: all 4 wheels + tires
- interior: seats, dashboard, steering wheel
- details: mirrors, lights, badges, exhaust
- glass: windows, windshield, headlights glass

Usage:
    blender -b --python split_rig.py -- input.glb output.glb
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

KEYWORDS = {
    "body": ["body", "chassis", "door", "hood", "bonnet", "trunk", "boot", "roof", "fender", "bumper"],
    "wheels": ["wheel", "tire", "tyre", "rim", "hub"],
    "interior": ["seat", "dash", "steering", "interior", "cockpit", "console"],
    "glass": ["glass", "window", "windshield", "windscreen", "headlight_glass", "lens"],
    "details": ["mirror", "light", "badge", "emblem", "exhaust", "antenna", "spoiler"],
}

def classify(name: str) -> str:
    name_lower = name.lower()
    for category, keywords in KEYWORDS.items():
        for kw in keywords:
            if kw in name_lower:
                return category
    return "body"  # default

def split_rig(input_path: str, output_path: str):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(input_path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=input_path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=input_path)
    else:
        raise ValueError(f"Unsupported: {ext}")

    # Create collections
    categories = {}
    scene = bpy.context.scene
    for cat in KEYWORDS.keys():
        coll = bpy.data.collections.new(cat)
        scene.collection.children.link(coll)
        categories[cat] = coll

    # Classify objects
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        cat = classify(obj.name)
        # Unlink from master
        for coll in obj.users_collection:
            coll.objects.unlink(obj)
        categories[cat].objects.link(obj)

    # Remove empty collections
    for name, coll in categories.items():
        if len(coll.objects) == 0:
            scene.collection.children.unlink(coll)
            bpy.data.collections.remove(coll)

    # Remove orphans
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

    # Export
    out_ext = os.path.splitext(output_path)[1].lower()
    if out_ext in (".glb", ".gltf"):
        bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB")
    elif out_ext == ".fbx":
        bpy.ops.export_scene.fbx(filepath=output_path)

    print(f"Split rig: {input_path} -> {output_path}")
    for name, coll in categories.items():
        try:
            print(f"  {name}: {len(coll.objects)} objects")
        except:
            pass

if __name__ == "__main__":
    args = parse_args()
    if len(args) < 2:
        print("Usage: blender -b --python split_rig.py -- input.glb output.glb")
        sys.exit(1)
    split_rig(args[0], args[1])

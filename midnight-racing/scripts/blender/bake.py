"""
scripts/blender/bake.py — PBR texture baking for game-ready materials.
- Bake: diffuse (albedo), normal, roughness, metallic, AO, clearcoat
- Output: 2048×2048 PNG textures (configurable)
- UV unwrap first if needed

Usage:
    blender -b --python bake.py -- input.glb output_dir/ [--size 2048]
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

def create_pbr_material(name: str) -> bpy.types.Material:
    """Create a standard PBR material with all necessary inputs."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    # Principled BSDF
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)

    # Image texture nodes for each PBR channel
    channels = ["BaseColor", "Normal", "Roughness", "Metallic", "AO", "Clearcoat"]
    tex_nodes = {}
    for i, ch in enumerate(channels):
        tex = nodes.new("ShaderNodeTexImage")
        tex.location = (-400, 300 - i * 250)
        tex_nodes[ch] = tex

        # Connect to BSDF
        if ch == "BaseColor":
            links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        elif ch == "Normal":
            normal_map = nodes.new("ShaderNodeNormalMap")
            normal_map.location = (-200, 300 - i * 250)
            links.new(tex.outputs["Color"], normal_map.inputs["Color"])
            links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
        elif ch == "Roughness":
            links.new(tex.outputs["Color"], bsdf.inputs["Roughness"])
        elif ch == "Metallic":
            links.new(tex.outputs["Color"], bsdf.inputs["Metallic"])
        elif ch == "AO":
            # Mix AO with BaseColor
            mix = nodes.new("ShaderNodeMixRGB")
            mix.blend_type = "MULTIPLY"
            mix.location = (-200, 300)
            mix.inputs["Fac"].default_value = 1.0
            links.new(tex_nodes["BaseColor"].outputs["Color"], mix.inputs[1])
            links.new(tex.outputs["Color"], mix.inputs[2])
            links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
        elif ch == "Clearcoat":
            links.new(tex.outputs["Color"], bsdf.inputs["Clearcoat"])

    # Output
    output = nodes.new("ShaderNodeOutputMaterial")
    output.location = (300, 0)
    links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])

    return mat, tex_nodes

def bake_textures(input_path: str, output_dir: str, size: int = 2048):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(input_path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=input_path)
    else:
        raise ValueError(f"Unsupported: {ext}")

    os.makedirs(output_dir, exist_ok=True)

    # Set render settings for baking
    bpy.context.scene.render.engine = "CYCLES"
    bpy.context.scene.cycles.device = "GPU" if bpy.context.preferences.addons["cycles"].preferences.has_devices else "CPU"
    bpy.context.scene.cycles.samples = 64
    bpy.context.scene.render.bake.margin = 16

    base_name = os.path.splitext(os.path.basename(input_path))[0]

    # Process each mesh object
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue

        # Ensure UV
        if not obj.data.uv_layers:
            bpy.context.view_layer.objects.active = obj
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)

        # Create material with image textures
        mat, tex_nodes = create_pbr_material(f"{obj.name}_PBR")
        if obj.data.materials:
            obj.data.materials[0] = mat
        else:
            obj.data.materials.append(mat)

        # Bake each channel
        channels = ["BaseColor", "Normal", "Roughness", "Metallic", "AO", "Clearcoat"]
        bake_types = {
            "BaseColor": "DIFFUSE",
            "Normal": "NORMAL",
            "Roughness": "ROUGHNESS",
            "Metallic": "METALLIC",
            "AO": "AO",
            "Clearcoat": "EMIT",  # Bake clearcoat as emit (custom)
        }

        for ch in channels:
            # Create image
            img = bpy.data.images.new(f"{base_name}_{ch}", width=size, height=size, alpha=False)
            img.file_format = "PNG"
            tex_nodes[ch].image = img

            # Select texture node for baking
            bpy.context.view_layer.objects.active = obj
            for node in mat.node_tree.nodes:
                node.select = False
            tex_nodes[ch].select = True
            mat.node_tree.nodes.active = tex_nodes[ch]

            # Bake
            bpy.ops.object.bake(type=bake_types[ch])

            # Save
            output_path = os.path.join(output_dir, f"{base_name}_{ch.lower()}.png")
            img.filepath_raw = output_path
            img.save()
            print(f"Baked {ch}: {output_path}")

if __name__ == "__main__":
    args = parse_args()
    if len(args) < 2:
        print("Usage: blender -b --python bake.py -- input.glb output_dir/ [--size 2048]")
        sys.exit(1)

    input_path = args[0]
    output_dir = args[1]
    size = 2048
    if "--size" in args:
        size = int(args[args.index("--size") + 1])

    bake_textures(input_path, output_dir, size)

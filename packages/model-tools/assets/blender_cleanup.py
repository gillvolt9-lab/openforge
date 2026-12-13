"""Blender headless cleanup for OpenForge. Imports a GLB, merges duplicate vertices, recalculates
normals, optionally decimates to a triangle target, re-exports a GLB and prints a JSON report.

Usage: blender -b --factory-startup --python blender_cleanup.py -- <in.glb> <out.glb> <target_tris|0>
"""
import sys, json, bpy

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst, target = argv[0], argv[1], int(argv[2])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]


def tris():
    deps = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in meshes:
        e = o.evaluated_get(deps)
        m = e.to_mesh()
        m.calc_loop_triangles()
        total += len(m.loop_triangles)
        e.to_mesh_clear()
    return total


before = tris()
for o in meshes:
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0001)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if target > 0 and before > target:
        mod = o.modifiers.new("OpenForgeDecimate", "DECIMATE")
        mod.ratio = max(0.01, min(1.0, target / before))
        bpy.ops.object.modifier_apply(modifier=mod.name)
after = tris()
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB")
print("OPENFORGE_REPORT " + json.dumps({"blender": bpy.app.version_string, "meshes": len(meshes), "trianglesBefore": before, "trianglesAfter": after}))

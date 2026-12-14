"""Headless check: blender -b --factory-startup --python test_addon.py -- <openforge project dir>"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True

import bpy
import openforge

project = sys.argv[sys.argv.index("--") + 1]
openforge.register()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32)
sphere = bpy.context.active_object
sphere.name = "Orb Test"
scene = bpy.context.scene

assert bpy.ops.openforge.inspect() == {"FINISHED"}
before = openforge.stats([sphere])["triangles"]
assert bpy.ops.openforge.cleanup(target_triangles=500) == {"FINISHED"}
after = openforge.stats([sphere])["triangles"]
assert after < before / 2, (before, after)

scene.openforge_project = project + "-not-a-project"
try:
    bpy.ops.openforge.send()
    raise AssertionError("exported to a folder that is not a project")
except RuntimeError:
    pass
scene.openforge_project = project
assert bpy.ops.openforge.send() == {"FINISHED"}
assert bpy.ops.openforge.send() == {"FINISHED"}  # second send must not overwrite
inbox = os.path.join(project, ".openforge", "inbox")
assert sorted(os.listdir(inbox)) == ["Orb-Test-1.glb", "Orb-Test.glb"], os.listdir(inbox)
openforge.unregister()
print("OPENFORGE_ADDON_OK")

"""OpenForge for Blender: inspect and clean up meshes, and hand them to an OpenForge project.

Exports go to <project>/.openforge/inbox; OpenForge Desktop (Asset Library -> Import Blender inbox)
validates and imports them. Nothing is sent over the network.
"""
bl_info = {
    "name": "OpenForge",
    "author": "OpenForge contributors",
    "version": (0, 1, 0),
    "blender": (4, 2, 0),
    "location": "View3D > Sidebar > OpenForge",
    "description": "Mesh checks, cleanup and hand-off to an OpenForge project",
    "category": "Import-Export",
}

import os
import re

import bpy


def project_dir(context):
    path = bpy.path.abspath(context.scene.openforge_project)
    if not path or not os.path.isfile(os.path.join(path, ".openforge", "project.json")):
        return None
    return path


def selected_meshes(context):
    return [o for o in context.selected_objects if o.type == "MESH"]


def stats(objects):
    deps = bpy.context.evaluated_depsgraph_get()
    total = {"objects": len(objects), "vertices": 0, "triangles": 0, "materials": set(), "missing_uvs": []}
    for obj in objects:
        evaluated = obj.evaluated_get(deps)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        total["vertices"] += len(mesh.vertices)
        total["triangles"] += len(mesh.loop_triangles)
        total["materials"].update(s.material.name for s in obj.material_slots if s.material)
        if not mesh.uv_layers:
            total["missing_uvs"].append(obj.name)
        evaluated.to_mesh_clear()
    total["materials"] = sorted(total["materials"])
    return total


class OPENFORGE_OT_inspect(bpy.types.Operator):
    bl_idname = "openforge.inspect"
    bl_label = "Inspect selection"

    def execute(self, context):
        meshes = selected_meshes(context)
        if not meshes:
            self.report({"WARNING"}, "Select at least one mesh")
            return {"CANCELLED"}
        s = stats(meshes)
        text = f"{s['objects']} mesh(es), {s['triangles']} tris, {s['vertices']} verts, {len(s['materials'])} material(s)"
        if s["missing_uvs"]:
            text += f", no UVs: {', '.join(s['missing_uvs'])}"
        context.scene.openforge_report = text
        self.report({"INFO"}, text)
        return {"FINISHED"}


class OPENFORGE_OT_cleanup(bpy.types.Operator):
    bl_idname = "openforge.cleanup"
    bl_label = "Clean up selection"
    bl_options = {"REGISTER", "UNDO"}

    merge_distance: bpy.props.FloatProperty(name="Merge distance", default=0.0001, min=0.0)
    target_triangles: bpy.props.IntProperty(name="Target triangles (0 = keep)", default=0, min=0)

    def execute(self, context):
        meshes = selected_meshes(context)
        if not meshes:
            self.report({"WARNING"}, "Select at least one mesh")
            return {"CANCELLED"}
        before = stats(meshes)["triangles"]
        for obj in meshes:
            context.view_layer.objects.active = obj
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.remove_doubles(threshold=self.merge_distance)
            bpy.ops.mesh.normals_make_consistent(inside=False)
            bpy.ops.object.mode_set(mode="OBJECT")
            if 0 < self.target_triangles < before:
                modifier = obj.modifiers.new("OpenForgeDecimate", "DECIMATE")
                modifier.ratio = max(0.01, self.target_triangles / before)
                bpy.ops.object.modifier_apply(modifier=modifier.name)
        context.scene.openforge_report = f"{before} -> {stats(meshes)['triangles']} triangles"
        self.report({"INFO"}, context.scene.openforge_report)
        return {"FINISHED"}


class OPENFORGE_OT_send(bpy.types.Operator):
    bl_idname = "openforge.send"
    bl_label = "Send selection to OpenForge"

    def execute(self, context):
        root = project_dir(context)
        if not root:
            self.report({"ERROR"}, "Choose a folder that is an OpenForge project (has .openforge/project.json)")
            return {"CANCELLED"}
        meshes = selected_meshes(context)
        if not meshes:
            self.report({"WARNING"}, "Select at least one mesh")
            return {"CANCELLED"}
        inbox = os.path.join(root, ".openforge", "inbox")
        os.makedirs(inbox, exist_ok=True)
        base = re.sub(r"[^A-Za-z0-9_-]+", "-", (context.active_object or meshes[0]).name).strip("-") or "model"
        path, n = os.path.join(inbox, base + ".glb"), 1
        while os.path.exists(path):  # never overwrite an earlier hand-off
            path, n = os.path.join(inbox, f"{base}-{n}.glb"), n + 1
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True)
        context.scene.openforge_report = f"Sent {os.path.basename(path)}"
        self.report({"INFO"}, context.scene.openforge_report)
        return {"FINISHED"}


class OPENFORGE_PT_panel(bpy.types.Panel):
    bl_label = "OpenForge"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "OpenForge"

    def draw(self, context):
        layout = self.layout
        layout.prop(context.scene, "openforge_project", text="Project")
        if not project_dir(context):
            layout.label(text="Pick an OpenForge project folder", icon="INFO")
        layout.operator("openforge.inspect", icon="VIEWZOOM")
        layout.operator("openforge.cleanup", icon="BRUSH_DATA")
        layout.operator("openforge.send", icon="EXPORT")
        if context.scene.openforge_report:
            layout.label(text=context.scene.openforge_report)


CLASSES = (OPENFORGE_OT_inspect, OPENFORGE_OT_cleanup, OPENFORGE_OT_send, OPENFORGE_PT_panel)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.openforge_project = bpy.props.StringProperty(name="OpenForge project", subtype="DIR_PATH")
    bpy.types.Scene.openforge_report = bpy.props.StringProperty()


def unregister():
    del bpy.types.Scene.openforge_project
    del bpy.types.Scene.openforge_report
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)

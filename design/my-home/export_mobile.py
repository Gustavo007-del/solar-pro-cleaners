"""Run from Blender's Text Editor or with blender Courtyard.blend -b -P export_mobile.py."""
from pathlib import Path

import bpy


def export_mobile():
    source = bpy.data.scenes["Courtyard House"]
    root = Path(__file__).resolve().parents[2]
    target = root / "assets" / "my-home" / "courtyard.glb"
    target.parent.mkdir(parents=True, exist_ok=True)
    original = bpy.context.window.scene
    stage = bpy.data.scenes.new("Mobile export")
    generated = []
    try:
        bpy.context.window.scene = source
        deps = bpy.context.evaluated_depsgraph_get()
        for collection in source.collection.children:
            if collection.name == "Studio":
                continue
            pieces = []
            for item in collection.objects:
                if item.type == "EMPTY":
                    # Link the same locator so its stable name survives export.
                    stage.collection.objects.link(item)
                    continue
                mesh = bpy.data.meshes.new_from_object(item.evaluated_get(deps))
                copy = bpy.data.objects.new(item.name + " export", mesh)
                stage.collection.objects.link(copy)
                copy.matrix_world = item.matrix_world.copy()
                pieces.append(copy)
                generated.append(mesh)
            if pieces:
                bpy.context.window.scene = stage
                bpy.ops.object.select_all(action="DESELECT")
                for item in pieces:
                    item.select_set(True)
                bpy.context.view_layer.objects.active = pieces[0]
                bpy.ops.object.join()
                pieces[0].name = "Model_" + collection.name
                bpy.context.window.scene = source
        bpy.context.window.scene = stage
        bpy.ops.export_scene.gltf(filepath=str(target), use_active_scene=True,
                                  export_format="GLB", export_animations=False,
                                  export_cameras=False, export_lights=False, export_yup=True)
    finally:
        bpy.context.window.scene = original
        for obj in list(stage.objects):
            if obj.type == "MESH":
                bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.scenes.remove(stage)
        for mesh in generated:
            if mesh.users == 0:
                bpy.data.meshes.remove(mesh)


if __name__ == "__main__":
    export_mobile()

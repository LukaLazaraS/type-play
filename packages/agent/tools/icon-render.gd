extends Node
## TypePlay's icon render: build time only, never in a game a player gets. tools/icon.mjs copies the game, adds this
## script to the copy as an autoload (res://tp_icon.gd), points the copy's main scene at an empty one, exports the copy
## for the web and opens it in the hidden browser. Here the game's own icon scene (res://icon/icon.tscn, written by the
## icon call from the game's own art) is drawn once into a square SubViewport and handed over as a PNG in
## window.__tpIcon ({ ok, png } or { ok: false, error }). The GPU read-back happens in this copy only.

const SCENE := "res://icon/icon.tscn"
const SIZE := 1024
## Frames to let the scene settle (a _ready that builds its art, a tween's first step, a 3D model's import).
const SETTLE_FRAMES := 20

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	if not OS.has_feature("web"):
		return
	_render.call_deferred()

func _render() -> void:
	if not ResourceLoader.exists(SCENE):
		_send({"ok": false, "error": "there is no res://icon/icon.tscn"})
		return
	var packed = load(SCENE)
	if packed == null or not (packed is PackedScene):
		_send({"ok": false, "error": "res://icon/icon.tscn did not load (see the errors above)"})
		return
	var vp := SubViewport.new()
	vp.size = Vector2i(SIZE, SIZE)
	vp.transparent_bg = false
	vp.own_world_3d = true
	vp.msaa_2d = Viewport.MSAA_4X
	vp.msaa_3d = Viewport.MSAA_4X
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	add_child(vp)
	var node = packed.instantiate()
	if node == null:
		_send({"ok": false, "error": "res://icon/icon.tscn could not be instanced"})
		return
	vp.add_child(node)
	for i in SETTLE_FRAMES:
		await get_tree().process_frame
	await RenderingServer.frame_post_draw
	var img := vp.get_texture().get_image()
	if img == null or img.is_empty():
		_send({"ok": false, "error": "the icon scene drew nothing"})
		return
	img.convert(Image.FORMAT_RGB8)
	_send({"ok": true, "png": Marshalls.raw_to_base64(img.save_png_to_buffer())})

func _send(d: Dictionary) -> void:
	JavaScriptBridge.eval("window.__tpIcon = " + JSON.stringify(d) + ";", true)

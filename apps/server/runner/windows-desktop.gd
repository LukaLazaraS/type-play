extends Node
# TypePlay's desktop helper (apps/server/README.md "Windows export"): added by windows-prepare.mjs to the scratch copy a
# Windows export is made from, never to the game's own folder. Two things a phone-first game needs on a computer:
# - the window fits the screen it opens on: a portrait game made at 720x1280 is taller than a 1080p screen, so a window
#   bigger than 90% of the screen's free area (without the taskbar) is scaled down, its shape kept, and centred;
# - F11 or Alt+Enter turn full screen on and off (Windows' usual keys; the game's own keys are left alone).
# Closing the window quits the game as before. No lambdas (a lambda kept past its script crashes the close: the
# close check, packages/agent/tools/exit-check.mjs).

const ROOM := 0.9


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	# Only the Windows build (a web export of the same copy would shrink its canvas to the window it fits).
	if DisplayServer.get_name() == "headless" or not OS.has_feature("windows"):
		set_process_input(false)
		return
	_fit.call_deferred()


func _fit() -> void:
	var win := get_window()
	if win == null or win.mode != Window.MODE_WINDOWED:
		return
	var usable := DisplayServer.screen_get_usable_rect(win.current_screen)
	if usable.size.x <= 0 or usable.size.y <= 0:
		return
	var size := Vector2(win.size)
	var room := Vector2(usable.size) * ROOM
	var scale := minf(room.x / size.x, room.y / size.y)
	if scale < 1.0:
		size = (size * scale).floor()
		win.size = Vector2i(size)
	win.position = usable.position + (usable.size - win.size) / 2


func _input(event: InputEvent) -> void:
	var key := event as InputEventKey
	if key == null or not key.pressed or key.echo:
		return
	var enter := key.keycode == KEY_ENTER or key.keycode == KEY_KP_ENTER
	if key.keycode == KEY_F11 or (enter and key.alt_pressed):
		var win := get_window()
		if win.mode == Window.MODE_FULLSCREEN or win.mode == Window.MODE_EXCLUSIVE_FULLSCREEN:
			win.mode = Window.MODE_WINDOWED
			_fit.call_deferred()
		else:
			win.mode = Window.MODE_FULLSCREEN
		get_viewport().set_input_as_handled()

# TypePlay's helper (use it, never change it): the game's tunable numbers. The player changes them with sliders in the
# app's Tune panel, with no AI, so every number a player may want to change (speeds, gravity, jump, spawn rates, lives,
# timers) is read from here, never typed into the code. They live in res://tuning.json (rules/BASE.md "Tunable numbers").
#
#   const Tuning = preload("res://lib/tuning.gd")
#   velocity.y += Tuning.value("gravity") * delta     # a float
#   lives = Tuning.whole("lives")                     # an int (rounded)
#
# Each number is the player's saved one ("value"), else "default", always within "min".."max". The app's preview passes
# the numbers being tried after `--` on the command line (`-- --tuning={"gravity":1800}`), and those win, within min..max.
# A name that tuning.json lacks is an error (and 0): every name the code reads must be in the file.
extends RefCounted

static var _numbers: Dictionary = {}
static var _loaded: bool = false

## The number called `name` in res://tuning.json.
static func value(name: String) -> float:
	if not _loaded:
		_load()
	if not _numbers.has(name):
		push_error("tuning.json has no number called \"%s\"" % name)
		return 0.0
	return _numbers[name]

## The same number as a whole number (counts: lives, enemies, waves).
static func whole(name: String) -> int:
	return roundi(value(name))

static func _is_number(x: Variant) -> bool:
	return typeof(x) == TYPE_FLOAT or typeof(x) == TYPE_INT

static func _load() -> void:
	_loaded = true
	if not FileAccess.file_exists("res://tuning.json"):
		push_error("res://tuning.json is missing")
		return
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://tuning.json"))
	if typeof(data) != TYPE_DICTIONARY:
		push_error("tuning.json is not one JSON object")
		return
	var tried := _tried()
	for name in data:
		var e: Variant = data[name]
		if typeof(e) != TYPE_DICTIONARY:
			continue
		var lo: Variant = e.get("min")
		var hi: Variant = e.get("max")
		var number: Variant = e.get("value", e.get("default"))
		if not (_is_number(lo) and _is_number(hi) and _is_number(number)):
			push_error("tuning.json \"%s\" needs numbers for default, min and max" % name)
			continue
		if tried.has(name) and _is_number(tried[name]):
			number = tried[name]
		_numbers[String(name)] = clampf(float(number), float(lo), float(hi))

## The numbers the preview is trying: `--tuning=<JSON object of name: number>` after `--`.
static func _tried() -> Dictionary:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--tuning="):
			var parsed: Variant = JSON.parse_string(arg.substr(9))
			if typeof(parsed) == TYPE_DICTIONARY:
				return parsed
	return {}

"""Level recipes: one dict per floor. Edit or add entries, then run generate.py.

W, H     board size (cells, including the wall border)
segs     straight stretches in Sam's intended route (more = longer, twistier)
free     pieces the player may drag/turn on this floor
move     how many of those start in the wrong place (the rest start turned wrong)
mech     extra pieces on the route: 'bridge', 'belt', 'press', 'pusher'
holes    decoy holes; walls: decoy walls
easy     prefer roomier timing (good for early levels)
slack    minimum real-time slack (1.0 = a typical player just makes it)
budget   seconds to spend searching per floor
A level with several floors is a list of several dicts; Sam rides an elevator between them.
"""
B = lambda **k: {**dict(W=12, H=7, holes=7, walls=5, budget=150), **k}
S = {
 5:  [B(segs=3, free=2, move=1, mech=[], easy=1)],
 6:  [B(segs=4, free=2, move=2, mech=[], easy=1)],
 7:  [B(segs=3, free=2, move=0, mech=['bridge'], easy=1)],
 8:  [B(segs=4, free=3, move=1, mech=['bridge'], easy=1)],
 9:  [B(segs=3, free=2, move=1, mech=['belt'], easy=1)],
 10: [B(segs=5, free=3, move=2, mech=['bridge', 'bridge'], H=8, holes=10)],
 11: [B(segs=4, free=2, move=1, mech=['press'], easy=1)],
 12: [B(segs=3, free=2, move=1, mech=[], easy=1), B(segs=3, free=2, move=1, mech=['bridge'])],
 13: [B(segs=4, free=2, move=1, mech=['pusher'], H=8)],
 14: [B(segs=5, free=3, move=2, mech=['belt', 'bridge'], H=8, holes=10)],
 15: [B(segs=5, free=3, move=2, mech=['press', 'bridge'], H=8, holes=10)],
 16: [B(segs=4, free=2, move=2, mech=['belt']), B(segs=4, free=3, move=1, mech=['bridge'], H=8)],
 17: [B(segs=6, free=3, move=3, mech=['pusher', 'bridge'], H=9, holes=12, walls=7)],
 18: [B(segs=6, free=3, move=2, mech=['bridge', 'bridge', 'press'], H=9, holes=12, walls=7)],
 19: [B(segs=5, free=3, move=2, mech=['press', 'belt'], H=8), B(segs=5, free=3, move=2, mech=['bridge', 'pusher'], H=8, holes=10)],
 20: [B(segs=6, free=3, move=3, mech=['belt', 'bridge', 'press'], H=9, holes=12, walls=7)],
 21: [B(segs=6, free=3, move=3, mech=['pusher', 'belt', 'bridge'], H=9, holes=12, walls=7)],
 22: [B(segs=4, free=2, move=1, mech=['belt']), B(segs=4, free=2, move=1, mech=['bridge'], H=8), B(segs=5, free=3, move=2, mech=['press', 'pusher'], H=8, holes=10)],
 23: [B(segs=6, free=3, move=3, mech=['bridge', 'bridge', 'pusher'], H=9, holes=12, walls=7)],
 24: [B(segs=5, free=3, move=2, mech=['belt', 'bridge'], H=8, holes=10), B(segs=5, free=3, move=2, mech=['pusher', 'press'], H=8, holes=10), B(segs=6, free=3, move=2, mech=['bridge', 'belt', 'bridge'], H=9, holes=12, walls=7)],
}

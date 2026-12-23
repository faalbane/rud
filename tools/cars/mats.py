"""What cars are made of. One table for the builder, the preview and the game (pack.mjs copies it into the glb): name, linear albedo, roughness, metal, clear coat, kind."""
def lin(c): c = [int(c.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)]; return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)
# kinds the shader knows
PLAIN, PAINTED, GLASSY, LENSY, HEADL, TAILL, TURN, BEACON, SKIN, TYRE, MESH, INSIDE, STRIPE, REVERSE, SCREENY, BAG, SEAM = range(17)
T = [
 # name        albedo                 rough metal coat kind
 ('PAINT',    (1, 1, 1),              .45, .0, 1., PAINTED),
 ('WHITE',    (.74, .74, .72),        .45, .0, 1., PAINTED),     # second colour, lacquered
 ('BLACKP',   (.012, .012, .014),     .40, .0, 1., PAINTED),     # black lacquer
 ('GAP',      (.004, .004, .004),     1.0, .0, 0., SEAM),      # shut lines; thinner than a pixel from a few metres on, so they fade into the paint
 ('PLASTIC',  (.022, .022, .024),     .72, .0, 0., PLAIN),     # grained bumper plastic
 ('GLOSS',    (.008, .008, .009),     .16, .0, .7, PLAIN),     # piano black, window frames
 ('CHROME',   (.78, .79, .80),        .10, 1., 0., PLAIN),
 ('ALU',      (.55, .56, .58),        .38, 1., 0., PLAIN),
 ('STEEL',    (.30, .30, .31),        .52, 1., 0., PLAIN),
 ('IRON',     (.055, .052, .05),      .70, .4, 0., PLAIN),     # chassis, axles
 ('TYRE',     (.020, .020, .021),     .88, .0, 0., TYRE),
 ('RIM',      (.50, .51, .53),        .30, 1., .5, PLAIN),
 ('RIMDARK',  (.045, .046, .05),      .32, .6, .5, PLAIN),
 ('DISC',     (.42, .41, .40),        .34, 1., 0., PLAIN),
 ('GLASS',    (.02, .025, .024),      .03, .0, 0., GLASSY),
 ('PRIVACY',  (.006, .007, .008),     .03, .0, 0., GLASSY),    # tinted rear windows
 ('LENS',     (.30, .31, .32),        .05, .0, 0., LENSY),     # clear cover of a lamp
 ('LENSRED',  (.32, .010, .008),      .08, .0, .6, TAILL),     # tail lamp body
 ('LAMPCUP',  (.62, .63, .65),        .18, 1., 0., PLAIN),     # reflector
 ('HEAD',     (.80, .82, .85),        .10, .0, 0., HEADL),
 ('DRL',      (.85, .87, .90),        .20, .0, 0., HEADL),
 ('BRAKE',    (.55, .015, .010),      .12, .0, .6, TAILL),
 ('AMBER',    (.60, .17, .010),       .14, .0, .6, TURN),
 ('BACKUP',   (.62, .62, .62),        .16, .0, .6, REVERSE),
 ('SEAT',     (.040, .040, .044),     .85, .0, 0., INSIDE),
 ('LEATHER',  (.18, .095, .045),      .55, .0, 0., INSIDE),
 ('BEIGE',    (.30, .25, .19),        .80, .0, 0., INSIDE),
 ('DASH',     (.018, .018, .020),     .66, .0, 0., INSIDE),
 ('SCREEN',   (.01, .02, .03),        .10, .0, 0., SCREENY),
 ('UNDER',    (.016, .015, .015),     .95, .0, 0., PLAIN),
 ('MOTOR',    (.12, .12, .125),       .55, .7, 0., PLAIN),
 ('PLATE',    (1, 1, 1),              .45, .0, 0., SKIN),      # skins.webp through uv
 ('SKINP',    (1, 1, 1),              .45, .0, 1., SKIN),      # the same, lacquered (liveries)
 ('GRILLE',   (.010, .010, .011),     .45, .0, .2, MESH),      # honeycomb, cut in the shader
 ('REFLR',    (.42, .012, .010),      .20, .0, 0., PLAIN),     # red reflector
 ('YELLOW',   lin('#f3b21b'),         .45, .0, 1., PLAIN),
 ('SCHOOL',   lin('#f0a31c'),         .45, .0, 1., PAINTED),
 ('BEACONR',  (.55, .010, .010),      .12, .0, .6, BEACON),
 ('BEACONB',  (.010, .040, .55),      .12, .0, .6, BEACON),
 ('BEACONW',  (.70, .72, .75),        .12, .0, .6, BEACON),
 ('BLUEP',    lin('#17479e'),         .45, .0, 1., PLAIN),
 ('GOLDP',    lin('#c79a2e'),         .45, .0, 1., PLAIN),
 ('REDP',     lin('#b01e22'),         .45, .0, 1., PLAIN),
 ('GREENP',   lin('#1f6b45'),         .45, .0, 1., PLAIN),
 ('CREAM',    lin('#efe3c8'),         .45, .0, 1., PAINTED),
 ('PINKP',    lin('#e79bb3'),         .45, .0, 1., PAINTED),
 ('SKYP',     lin('#7fc3d8'),         .45, .0, 1., PAINTED),
 ('CANVAS',   (.62, .60, .56),        .80, .0, 0., PLAIN),     # trailer walls, matt white
 ('GREYP',    (.20, .205, .21),       .55, .0, .3, PLAIN),
 ('WOOD',     (.17, .105, .055),      .80, .0, 0., PLAIN),
 ('ORANGEP',  lin('#e2570e'),         .45, .0, 1., PAINTED),
 ('POLISH',   (.68, .69, .71),        .20, 1., 0., PLAIN),     # polished tank
 ('CONCRETE', (.30, .29, .27),        .92, .0, 0., PLAIN),     # splashes on the mixer
 ('SIGN',     (.90, .82, .58),        .35, .0, .3, SCREENY),   # lit roof sign
 ('AIRBAG',   (.72, .72, .70),        .90, .0, 0., BAG),       # hidden until the crash
 ('SKINO',    (1, 1, .9),             .45, .0, 1., SKIN),      # a picture only some of them have, three to choose from
 ('TAG',      (1, 1, 1),              .45, .0, 0., STRIPE),    # number plate, one of 32
 ('SKINW',    (.74, .74, .72),        .45, .0, 1., SKIN),      # a picture over white, over black
 ('SKINK',    (.012, .012, .014),     .45, .0, 1., SKIN),
]
NAMES = [t[0] for t in T]; ID = {n: i for i, n in enumerate(NAMES)}
for n, i in ID.items(): globals()[n] = i
# parts that move or come off on their own; the first ten are the bits of BodyState.lost
PARTS = ['wheel FL', 'wheel FR', 'wheel RL', 'wheel RR', 'bonnet', 'boot', 'front bumper', 'rear bumper', 'left door', 'right door', 'body', 'mirror L', 'mirror R', 'roof', 'rear left door', 'rear right door', 'lamp FL', 'lamp FR', 'lamp RL', 'lamp RR', 'windscreen', 'inside', 'steering wheel', 'drum', 'load', 'wheels more']
P_FL, P_FR, P_RL, P_RR, P_BONNET, P_BOOT, P_FBUMP, P_RBUMP, P_DOORL, P_DOORR, P_BODY, P_MIRL, P_MIRR, P_ROOF, P_RDOORL, P_RDOORR, P_LFL, P_LFR, P_LRL, P_LRR, P_SCREEN, P_IN, P_WHEEL, P_DRUM, P_LOAD, P_MORE = range(26)
SWAP = {P_DOORR: P_DOORL, P_MIRR: P_MIRL, P_RDOORR: P_RDOORL, P_LFR: P_LFL, P_LRR: P_LRL, P_FR: P_FL, P_RR: P_RL}

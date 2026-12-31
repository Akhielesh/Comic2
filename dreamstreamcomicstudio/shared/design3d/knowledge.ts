// What a designer already knows before drawing: how big a kind of thing is, how it is proportioned, how it is laid
// out, and what it cannot do without. The model is given the entry that fits what was asked, and the review holds the
// result to it. Figures are ordinary ones for the kind, not limits: a person who asks for something else gets it.

export interface ObjectKnowledge {
  id: string;
  label: string;
  /** Words in a request or a title that mean it. The first entry that matches wins, so the particular come first. */
  words: RegExp;
  /** Height and width as shares of depth (front to back), lowest and highest that still read as the thing. */
  shape?: { height?: [number, number]; width?: [number, number] };
  /** Ordinary depth in mm and mass in kg at that size, to judge weight by. */
  usual?: { depth: [number, number]; mass: [number, number] };
  /** What it needs to be one: a name for people, and what counts as having it. */
  needs: [string, RegExp][];
  /** How it is laid out, with figures. Read by the model before it designs. */
  brief: string;
  /** The engineered base that makes one, when there is one. */
  base?: string;
}

const has = (...words: string[]): RegExp => new RegExp(`\\b(?:${words.join('|')})`, 'i');

export const KNOWLEDGE: readonly ObjectKnowledge[] = [
  {
    id: 'motorcycle', label: 'motorcycle', base: 'motorcycle',
    words: /\b(?:motor ?-?(?:bikes?|cycles?)|motorbikes?|e-?motorbikes?|(?:electric|sport|dirt|cafe|street|naked|adventure|futuristic|cyberpunk) ?bikes?|choppers?|scramblers?|mopeds?|scooters?)\b/i,
    shape: { height: [0.42, 0.76], width: [0.24, 0.52] }, usual: { depth: [1700, 2500], mass: [90, 330] },
    needs: [['two wheels', has('wheel', 'tyre', 'tire')], ['a fork', has('fork')], ['handlebars', has('handlebar', 'bars', 'grip')], ['a seat', has('seat', 'saddle')], ['a frame', has('frame', 'spar', 'chassis')], ['a swingarm', has('swing ?arm')], ['a motor', has('motor', 'engine')], ['a headlight', has('head ?light', 'head ?lamp', 'lamp')], ['a stand', has('stand')], ['footpegs', has('peg', 'foot')]],
    brief: 'Wheelbase 1350 to 1500 mm, overall 2000 to 2200 long, 1050 to 1200 high at the bars, 700 to 900 wide at the grips. Wheels about 600 mm over the tyre (front 120 wide, rear 180). Fork leans back 23 to 27 degrees from upright with 90 to 110 mm of trail. Seat 780 to 840 mm high, ground clearance 130 to 170 (more off road). Battery and motor sit low between the wheels; the swingarm (570 to 610 mm) pivots just behind the motor; the chain runs beside the rear tyre. Electric road bikes weigh 160 to 250 kg. It needs suspension you can see: a fork in front, a coil-over behind.'
  },
  {
    id: 'bicycle', label: 'bicycle',
    words: /\b(?:bicycles?|e-?bikes?|road ?bikes?|mountain ?bikes?|cycles?|bikes?)\b/i,
    shape: { height: [0.5, 0.72], width: [0.2, 0.48] }, usual: { depth: [1500, 1950], mass: [6, 30] },
    needs: [['two wheels', has('wheel', 'tyre', 'tire')], ['a frame', has('frame', 'tube')], ['a fork', has('fork')], ['handlebars', has('handlebar', 'bars')], ['a saddle', has('saddle', 'seat')], ['cranks and pedals', has('crank', 'pedal')], ['a chain', has('chain', 'belt')]],
    brief: 'Wheelbase 1000 to 1200 mm, wheels 622 or 584 mm rims (about 680 to 740 over the tyre, 28 to 60 wide). Head tube 67 to 73 degrees from level, seat tube 72 to 75. Diamond frame of tubes 28 to 45 mm across; bottom bracket 270 to 300 mm off the ground; saddle about 1000 mm high; cranks 170 mm; bars 420 (road) to 780 mm (mountain) wide. Wheel component style wire with 28 to 32 spokes. An e-bike battery is in or on the down tube, its motor at the cranks or rear hub. 8 to 25 kg.'
  },
  {
    id: 'robot_arm', label: 'robot arm', base: 'robot_arm',
    words: /\b(?:robot(?:ic)? ?arms?|manipulators?|cobots?|industrial robots?|pick[- ]and[- ]place)\b/i,
    needs: [['a base', has('base', 'plinth', 'mount', 'pedestal')], ['joints', has('joint', 'actuator', 'servo')], ['links', has('link', 'arm', 'limb')], ['a tool', has('gripper', 'tool', 'hand', 'claw', 'effector', 'suction')]],
    brief: 'Six joints: waist, shoulder and elbow carry the arm and are the big ones; three small ones make the wrist. Upper arm and forearm are close to equal and add up to the reach. Each joint is 60 to 80 percent of the size of the one before it. The plinth is bolted down and is wider than the shoulder. Bench arms reach 500 to 900 mm and weigh 5 to 30 kg; cables run along or inside the links.'
  },
  {
    id: 'rover', label: 'rover', base: 'rover',
    words: /\b(?:rovers?|ugv|delivery (?:robot|bot)s?|buggy|buggies|robot cars?|crawler|mars vehicle)\b/i,
    shape: { height: [0.3, 1.2], width: [0.5, 1.3] },
    needs: [['wheels or tracks', has('wheel', 'tyre', 'tire', 'track')], ['a body', has('body', 'chassis', 'hull')], ['a power source', has('battery', 'solar', 'panel')], ['suspension', has('rocker', 'bogie', 'suspension', 'arm', 'spring', 'shock')], ['a sensor or camera', has('camera', 'sensor', 'mast', 'lidar', 'lens', 'head')]],
    brief: 'Six wheels on rocker-bogie arms climb rocks up to about a wheel in height; four wheels with springs are faster. Wheels a quarter to a third of the length, half as wide as they are tall, square-shouldered with block tread. Body rides at least a wheel diameter up. Track close to three quarters of the length so it does not tip. Heavy battery low in the body; camera mast at the front, 400 mm or more above the deck; each wheel has its own hub motor.'
  },
  {
    id: 'helicopter', label: 'helicopter',
    words: /\b(?:helicopters?|choppers?|rotorcraft)\b/i,
    shape: { height: [0.2, 0.5], width: [0.12, 1.2] },
    needs: [['a main rotor', has('rotor', 'blade', 'propeller')], ['a tail boom', has('tail ?boom', 'boom', 'tail')], ['a tail rotor', has('tail ?rotor', 'fenestron', 'anti')], ['landing skids or wheels', has('skid', 'landing', 'wheel', 'gear')], ['a cabin', has('cabin', 'cockpit', 'fuselage', 'body', 'canopy')]],
    brief: 'Main rotor diameter about 1.0 to 1.1 times the body length, 2 to 5 long thin blades, chord a fifteenth to a twentieth of the radius, on a mast directly over the balance point. Tail rotor about a sixth of the main one, at the end of a slim boom longer than the cabin, standing clear of the main disc. Skids as wide as the cabin and a half.'
  },
  {
    id: 'quadcopter', label: 'multicopter', base: 'multicopter',
    words: /\b(?:quad ?-?(?:copters?|rotors?)|hexa ?-?copters?|octo ?-?copters?|multi ?-?(?:copters?|rotors?)|fpv|camera drones?|racing drones?|delivery drones?|vtol)\b/i,
    needs: [['motors', has('motor')], ['propellers', has('prop', 'rotor', 'blade')], ['arms', has('arm', 'frame', 'boom')], ['a battery', has('battery', 'pack', 'lipo')], ['flight electronics', has('flight', 'controller', 'stack', 'board', 'avionics', 'computer')]],
    brief: 'Everything follows from the propeller: neighbouring discs need a gap of a tenth of a propeller, and none may pass over the body. Thrust should be at least twice the weight. Five-inch (127 mm) racers: motor to motor 210 to 230 mm, 600 to 750 g, 28 mm motors, 4 or 6 cells. Camera drones: 200 to 240 mm propellers, moulded shell, gimbal under the nose, legs. Battery on the thrust centre. Neighbours spin opposite ways.'
  },
  {
    id: 'engine', label: 'engine',
    words: /\b(?:(?:jet|rocket|car|v ?-?(?:6|8|10|12)|combustion|radial|turbo ?fan|piston|steam|stirling) ?engines?|turbo ?(?:jets?|fans?|chargers?)|engines?)\b/i,
    needs: [['a case or block', has('block', 'case', 'housing', 'casing', 'duct')], ['its moving parts', has('piston', 'crank', 'fan', 'turbine', 'compressor', 'rotor', 'blade', 'nozzle')], ['pipes', has('pipe', 'manifold', 'line', 'hose', 'header')]],
    brief: 'Piston: cylinders at 1.1 to 1.2 bores apart, stroke about a bore, banks at 60 or 90 degrees, crank below, heads and cam covers with bolts, individual exhaust headers swept into a collector, intake above, belt and pulleys in front. Turbofan: fan a third of the length in diameter, spinner, 18 to 24 wide twisted blades, stepped core of smaller and smaller stages, combustor band, turbine, cone, with a half cutaway to show them.'
  },
  {
    id: 'fixed_wing', label: 'fixed-wing aircraft', base: 'aircraft',
    words: /\b(?:delta(?: |-)?(?:wings?)?|flying ?wings?|fixed[- ]wing|aero ?planes?|air ?planes?|aircrafts?|planes?|jets?|fighters?|gliders?|uavs?|unmanned|winged|wings?|air ?frames?)\b/i,
    needs: [['a wing', has('wing')], ['a body', has('fuselage', 'body', 'shell', 'pod')], ['propulsion', has('motor', 'fan', 'jet', 'prop', 'engine', 'turbine', 'thrust')], ['fins or winglets', has('fin', 'winglet', 'tail', 'stabili')], ['control surfaces', has('elevon', 'aileron', 'elevator', 'flap', 'rudder')], ['a battery', has('battery', 'pack', 'cell', 'fuel')]],
    brief: 'The nose is at -Y and a wing\'s leading edge faces it. A delta sweeps 50 to 65 degrees at the front and its trailing edge is straight; root chord is most of the body; tip chord about a seventh of the root; elevons fill the outer two thirds of the trailing edge. Balance point 5 to 12 percent of the mean chord ahead of the neutral point: battery in the nose, motors at the back. Small electric craft carry 40 to 90 g for each square decimetre of wing. Fins sit at the back, canted 15 to 30 degrees, or as winglets on the tips. Above 3000 m the air is a quarter thinner: more wing or more speed.'
  },
  {
    id: 'rocket', label: 'rocket',
    words: /\b(?:rockets?|launch vehicles?|space ?ships?|space ?crafts?|landers?|satellites?)\b/i,
    needs: [['a body', has('body', 'tank', 'stage', 'hull', 'bus', 'tube')], ['an engine or thrusters', has('engine', 'nozzle', 'thruster', 'bell')]],
    brief: 'A launch rocket stands along Z, 10 to 20 times as tall as it is wide: pointed ogive nose 2 to 4 diameters long, tanks with ring seams, bell nozzles at the foot (lathe, throat a third of the mouth), 3 or 4 fins or grid fins, interstage band, raceway pipe up the side. A lander is wide and low on splayed sprung legs whose span is greater than its height, tanks and engine under a deck. A satellite is a box with two long solar wings, a dish and thrusters.'
  },
  {
    id: 'submarine', label: 'underwater craft',
    words: /\b(?:submarines?|submersibles?|rovs?|auvs?|underwater (?:drone|robot|vehicle)s?)\b/i,
    needs: [['a pressure hull', has('hull', 'tube', 'body', 'sphere')], ['thrusters', has('thruster', 'prop', 'fan', 'motor')], ['a light or camera', has('light', 'camera', 'lamp', 'dome')]],
    brief: 'Pressure is carried by round shapes: tubes with domed ends, spheres. A streamlined one is 6 to 9 times as long as wide, fullest a third back. An open-frame robot is a box of tubes or plates with float foam on top, sealed electronics tube in the middle, weight and battery at the bottom, 4 to 8 ducted thrusters (two or four of them angled), clear dome camera and lights in front. Mark hulls sealed and set environment.fluid.'
  },
  {
    id: 'boat', label: 'boat',
    words: /\b(?:boats?|ships?|yachts?|sail ?boats?|catamarans?|kayaks?|canoes?|hydrofoils?|vessels?|speed ?boats?)\b/i,
    needs: [['a hull', has('hull', 'float', 'pontoon')], ['a deck', has('deck', 'cockpit', 'cabin')], ['something to drive it', has('motor', 'prop', 'sail', 'jet', 'engine', 'outboard', 'paddle')]],
    brief: 'Length 3 to 4.5 times the width for a motorboat, 8 or more for each hull of a catamaran. The hull is one loft along Y: sharp bow at -Y with the deck line rising to it, fullest just behind the middle, flat transom at the stern. Rails, cleats, windscreen, console, seats and an outboard or rudder make it read. Heavy things low and near the middle. Set environment.fluid so it is checked for floating.'
  },
  {
    id: 'car', label: 'car',
    words: /\b(?:cars?|sports ?cars?|super ?cars?|sedans?|suvs?|race ?cars?|hyper ?cars?|roadsters?|vans?|trucks?|pick ?ups?|go[- ]?karts?|vehicles?)\b/i,
    shape: { height: [0.2, 0.62], width: [0.34, 0.62] }, usual: { depth: [3400, 5400], mass: [700, 2900] },
    needs: [['four wheels', has('wheel', 'tyre', 'tire')], ['a body', has('body', 'shell', 'bodywork', 'chassis')], ['glass', has('glass', 'wind', 'canopy', 'screen')], ['headlights', has('head ?light', 'lamp', 'light')], ['tail lights', has('tail ?light', 'rear light', 'brake light')], ['doors or panel lines', has('door', 'panel', 'seam')]],
    brief: 'Overall 4300 to 4700 mm long, 1800 to 2000 wide; sports cars 1100 to 1250 high, saloons 1420 to 1480. Wheelbase 2600 to 2900. Wheels 640 to 720 over the tyre, square profile, 225 to 305 wide, with 10 to 20 mm inside the body side. Short front overhang; the windscreen lies back 60 degrees or more from upright; the glasshouse is narrower than the shoulders. Build the body as a lower loft and an upper glass loft along Y, cut the wheel arches (cylinder cuts, 60 mm bigger than the tyre), then add bumpers, splitter, sills, mirrors, lights, seams, vents, diffuser. 100 to 150 mm of ground clearance.'
  },
  {
    id: 'humanoid', label: 'humanoid robot',
    words: /\b(?:humanoids?|androids?|biped(?:al)?|robot (?:man|person|butler)|exo ?-?(?:suits?|skeletons?)|mechs?)\b/i,
    shape: { height: [2.2, 9] },
    needs: [['a head', has('head', 'visor', 'face')], ['a torso', has('torso', 'chest', 'body')], ['arms', has('arm', 'shoulder', 'elbow')], ['hands', has('hand', 'gripper', 'finger', 'claw')], ['legs', has('leg', 'thigh', 'shin', 'knee')], ['feet', has('foot', 'feet')]],
    brief: 'Seven and a half heads tall. Hips half-way up; knees a quarter of the way up; shoulders 0.82 of the height and a quarter of the height wide; hands reach mid-thigh; feet 0.15 of the height long. Show the machine: round actuators at shoulder, elbow, hip, knee and ankle (robot_joint), tapered links between them (robot_link), a slim waist, battery in the torso, visor with a light. Write one arm and one leg and mirror them about X.'
  },
  {
    id: 'quadruped', label: 'legged robot',
    words: /\b(?:quadrupeds?|robot ?dogs?|legged robots?|hexapods?|spider (?:robot|bot)s?|walking robots?)\b/i,
    needs: [['a body', has('body', 'torso', 'trunk')], ['legs', has('leg', 'thigh', 'shin', 'limb')], ['joints', has('joint', 'hip', 'knee', 'actuator')], ['feet', has('foot', 'feet', 'pad')], ['sensors', has('camera', 'sensor', 'lidar', 'eye', 'head')]],
    brief: 'Body about 600 to 700 mm long, 250 wide and 150 deep, standing at 500 to 600. Each leg: a hip joint turning about Y at the body\'s corner, a big one about X at the top of the thigh, a knee; thigh and shin equal, 250 to 330 mm, the knee bent back 80 to 110 degrees; rubber ball feet under the hips. Legs taper toward the foot. Cameras in the nose, battery slung low.'
  },
  {
    id: 'wind_turbine', label: 'wind turbine',
    words: /\b(?:wind ?(?:turbines?|mills?)|windmills?)\b/i,
    needs: [['blades', has('blade', 'rotor')], ['a hub', has('hub', 'spinner')], ['a nacelle', has('nacelle', 'generator', 'housing')], ['a tower', has('tower', 'mast', 'pole')]],
    brief: 'Three blades, each a twisted airfoil: root chord 8 percent of the blade\'s length, widest at a fifth, tip 2 percent, 12 to 18 degrees of twist falling to 0. Tower height 1 to 1.4 rotor diameters, tapering to 60 percent. The nacelle sits across the tower top, rotor upwind and clear of it, tilted up 5 degrees.'
  },
  {
    id: 'gearbox', label: 'gear mechanism',
    words: /\b(?:gear ?box(?:es)?|gear ?trains?|transmissions?|gears?|clock ?works?|watch movements?|differentials?|planetary)\b/i,
    needs: [['gears', has('gear', 'pinion', 'cog', 'wheel')], ['shafts', has('shaft', 'axle', 'pin', 'arbor')], ['bearings or a case', has('bearing', 'case', 'housing', 'plate', 'frame')]],
    brief: 'Meshing gears share one module, and their centres are module times (teeth1 + teeth2) / 2 apart: work the positions out from that. No gear under 12 teeth. Faces are 8 to 12 modules wide, the pinion a little wider. Every gear sits on a shaft held at both ends by bearings in a case or between plates. Planetary: ring teeth = sun + 2 x planet, planets evenly spaced. Leave the case open on one side, or clear, so the gears show.'
  },
  {
    id: 'chair', label: 'chair',
    words: /\b(?:chairs?|stools?|arm ?chairs?|office chairs?|gaming chairs?|sofas?|couch(?:es)?|bench(?:es)?)\b/i,
    needs: [['a seat', has('seat', 'cushion', 'pad')], ['legs or a base', has('leg', 'base', 'caster', 'foot', 'frame', 'sled')]],
    brief: 'Seat 430 to 460 mm high, 440 to 520 wide, 420 to 460 deep, tilted back 3 to 6 degrees; back 380 to 550 above the seat, leaning 98 to 108 degrees from it, curved to the lumbar at 200 above the seat; arms 200 to 250 above the seat. Office base: five spokes 640 to 700 across on casters (repeat radial 5), gas column, tilt box. Legs splay 5 to 10 degrees and end at the ground at the same height.'
  },
  {
    id: 'lamp', label: 'lamp',
    words: /\b(?:lamps?|lanterns?|chandeliers?|light fixtures?|desk lights?|floor lights?)\b/i,
    needs: [['a light source', has('bulb', 'led', 'light', 'diffuser', 'shade', 'glow')], ['a base or mount', has('base', 'stand', 'foot', 'mount', 'clamp', 'canopy')], ['an arm or stem', has('arm', 'stem', 'pole', 'rod', 'neck', 'cord')]],
    brief: 'Desk lamp: base 150 to 220 mm across and heavy enough to stay up with the head out, two arms of 300 to 400 mm with springs or friction joints, head 90 to 180 across, light 400 to 500 above the desk. Floor lamp 1500 to 1800 high. Give the light part glow, show the joints, the switch and the cable.'
  },
  {
    id: 'desk', label: 'table or desk',
    words: /\b(?:desks?|tables?|work ?benches?|work ?stations?|coffee tables?|night ?stands?)\b/i,
    needs: [['a top', has('top', 'surface', 'panel')], ['legs or a base', has('leg', 'base', 'frame', 'trestle', 'column', 'pedestal')]],
    brief: 'Desk and dining height 720 to 750 mm, coffee table 380 to 450; desk 1200 to 1800 wide by 600 to 800 deep; top 18 to 35 thick with a small edge radius; knee space 600 wide by 600 high. A beam or apron joins the legs or the top sags. Standing desk: two or three-stage columns, crossfoot 600 to 700 long, control panel, cable tray, crossbar.'
  },
  {
    id: 'headphones', label: 'headphones',
    words: /\b(?:head ?phones?|head ?sets?|ear ?(?:buds?|phones?)|vr (?:headset|goggles?))\b/i,
    needs: [['ear cups or pads', has('cup', 'pad', 'cushion', 'ear', 'lens', 'visor')], ['a band or strap', has('band', 'strap', 'arch', 'stem')]],
    brief: 'Headphones: about 170 wide, 190 high, 80 deep; ear cups 85 to 95 tall and 70 to 80 wide, 35 to 45 deep, on yokes that swivel, cushions 18 to 25 thick; headband arch of 75 to 85 radius with padding inside and sliders at both ends. The band is a pipe with a flat section and smooth:true. Write one cup and mirror it about X.'
  },
  {
    id: 'watch', label: 'watch',
    words: /\b(?:(?:smart|wrist)? ?watch(?:es)?|fitness (?:band|tracker)s?|wearables?)\b/i,
    needs: [['a case', has('case', 'body', 'housing')], ['a face', has('dial', 'screen', 'face', 'display', 'glass', 'crystal')], ['a strap', has('strap', 'band', 'bracelet', 'lug')], ['a crown or button', has('crown', 'button', 'pusher', 'bezel')]],
    brief: 'Case 38 to 46 mm across and 9 to 13 thick, lugs 20 to 24 apart curving down to the wrist, crown at 3 o\'clock 6 across, crystal slightly domed, sensor window under. Strap: pipe with a flat section [22, 3.5], smooth, curving down from both lugs. A mechanical dial has 12 markers (repeat radial), hands at 10:10, subdials, a stepped bezel.'
  },
  {
    id: 'speaker', label: 'speaker',
    words: /\b(?:speakers?|sound ?bars?|sub ?woofers?|amplifiers?|turn ?tables?|record players?|radios?)\b/i,
    needs: [['a cabinet', has('cabinet', 'body', 'case', 'enclosure', 'plinth')], ['drivers or a control face', has('driver', 'cone', 'woofer', 'tweeter', 'platter', 'knob', 'grille')]],
    brief: 'Bookshelf speaker 180 to 220 wide, 300 to 380 high, 250 to 300 deep, walls 18 thick with rounded edges. Woofer 130 to 165 across low on the front, tweeter 25 in a shallow waveguide above it with centres 150 to 190 apart, each a lathe cone with surround, dust cap and bolts; port, feet, terminals at the back.'
  },
  {
    id: 'camera', label: 'camera',
    words: /\b(?:cameras?|dslrs?|mirrorless|webcams?|telescopes?|binoculars?|microscopes?)\b/i,
    needs: [['a body or tube', has('body', 'tube', 'case')], ['a lens', has('lens', 'glass', 'optic', 'objective')], ['controls', has('dial', 'button', 'knob', 'ring', 'focus', 'grip')]],
    brief: 'Mirrorless body 125 to 140 wide, 75 to 95 high, 35 to 45 deep plus grip; lens 65 to 80 across with ribbed zoom and focus rings (torus or tube repeats), stepped barrel, domed front glass; viewfinder hump, hot shoe, shutter button on the grip, dials with knurled edges, screen on the back.'
  },
  {
    id: 'handheld', label: 'handheld device',
    words: /\b(?:phones?|smart ?phones?|tablets?|lap ?tops?|consoles?|game ?pads?|controllers?|remote|handhelds?|walkie|gadgets?|devices?|key ?boards?|computer mouse|enclosures?|cases?|housings?)\b/i,
    needs: [['a case', has('case', 'shell', 'body', 'housing', 'chassis', 'base', 'lid')], ['controls, a screen or ports', has('button', 'screen', 'display', 'key', 'stick', 'port', 'connector', 'knob', 'switch')]],
    brief: 'Sized for hands: a grip is 28 to 38 mm thick and 60 to 75 wide; thumbs reach 45 to 60; buttons are 7 to 12 across and stand 1 to 2 proud. Phone 147 x 72 x 8; laptop 304 x 215 x 15, lid hinged at 110 degrees; game controller 155 x 105 x 60. Walls 1.5 to 2.5, edge radii 3 to 10, a parting line round the middle, screws in the back, a gasket, ports in line with the board inside. Use round on every case box.'
  },
  {
    id: 'appliance', label: 'appliance',
    words: /\b(?:coffee (?:machine|maker)s?|espresso|blenders?|toasters?|kettles?|vacuums?|air purifiers?|fans?|mixers?|appliances?|3d printers?|printers?|heaters?|humidifiers?)\b/i,
    needs: [['a body', has('body', 'case', 'housing', 'shell', 'base', 'frame')], ['controls', has('button', 'knob', 'dial', 'screen', 'switch', 'panel', 'lever')], ['its working part', has('nozzle', 'spout', 'blade', 'jug', 'tank', 'group', 'bed', 'filter', 'element', 'brush', 'grille')]],
    brief: 'Counter appliances are 180 to 320 wide, 300 to 420 deep and under 420 high, to fit below a cupboard. Give them feet, a cable, a control panel at a readable tilt, a removable tank or tray, vents near anything hot, handles 120 long with 40 clear. Mix a moulded shell, brushed metal and one accent colour.'
  }
];

export const knowledgeOf = (id: string | undefined): ObjectKnowledge | undefined => (id ? KNOWLEDGE.find((k) => k.id === id) : undefined);

const FLIES_OR_SWIMS: ReadonlySet<string> = new Set(['fixed_wing', 'helicopter', 'quadcopter', 'submarine', 'rover', 'boat']);

/** What a request or a title is about, by its words. */
export const recognise = (text: string | undefined): ObjectKnowledge | undefined => {
  if (!text) return undefined;
  const found = KNOWLEDGE.find((k) => k.words.test(text));
  // A drone is a multicopter unless its wing, its rotor or the water is spoken of. What it carries does not change that.
  if (/\bdrones?\b/i.test(text) && !(found && FLIES_OR_SWIMS.has(found.id))) return knowledgeOf('quadcopter');
  return found ? found : /\brobots?\b/i.test(text) ? knowledgeOf('humanoid') : undefined;
};

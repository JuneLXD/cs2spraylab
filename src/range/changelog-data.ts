export type ChangelogSection = {
  id: string;
  title: string;
  items: readonly string[];
};

export type ChangelogRelease = {
  id: string;
  title: string;
  baselineCommit: string;
  sections: readonly ChangelogSection[];
};

export const latestChanges = {
  id: 'update-2026-10-05',
  title: 'Latest update',
  baselineCommit: '49d8ea6',
  sections: [
    {id: 'combat', title: 'Penetration & collaterals', items: [
      'Material-aware entry/exit rays carry damage through penetrable cover and multiple opponents. Range collaterals preserve physical target-mesh scoring.',
      'Shotgun pellets share discharge-level feedback and scoring; armor is consumed across pellets rather than reused for each hit.',
      'Installed-build recoil tables, shotgun patterns, spread transforms and penetration arithmetic have new offline verification fixtures.',
    ]},
    {id: 'weapons', title: 'Weapons & actions', items: [
      'Nova, XM1014, MAG-7, Sawed-Off and Zeus x27, with extracted cadence, accuracy, recoil, range and reserve data. Zeus is also available on slot 4.',
      'Finite reserves, magazine and interruptible shell reload states, slower silent reloads while holding R, and Zeus recharge.',
      'Knife slash/stab, hit/miss cooldowns and backstabs in Duel. Shotguns have ten native finishes each; Zeus has its seven available native finishes.',
    ]},
    {id: 'movement', title: 'Movement & traversal', items: [
      'Shared player/bot hull contacts, step-up, ramp, ladder, shallow-water and partner-support handling.',
      'Current native landing-factor arithmetic, centered bunnyhop window, jump-spam rejection and crouch/contact regressions.',
      'Experienced bots can quietly climb authored routes and coordinate partner boosts through the same physics as the player.',
    ]},
    {id: 'arenas', title: 'Arenas & team tactics', items: [
      'Fifteen new traversal/environment POIs add stairs, ramps, lofts, ladders, vents, glass, sliding gates and movable cargo to the existing cover catalog.',
      'Doors, breakable panels and displaced props update combat, movement, rendering and acoustics together.',
      'Evidence-led trades, synchronized entries, crossfires, shadow cues and knife-equipped opponents. Hidden enemy positions do not grant firing permission.',
    ]},
    {id: 'bot-behavior', title: 'Duel behavior', items: [
      'Committed weapon/range-aware exchanges and shot-confirmed burst timing replace repeated empty peek loops.',
      'Counterstrafe re-engagements, nearby-cover resets and changing firing lines keep open fights active while preserving deliberate escapes.',
      'Steadier uncertain sound bearings and fresh-audio priority improve contact expectations without revealing hidden targets.',
    ]},
    {id: 'connection', title: 'Responsive combat, radar & armor', items: [
      'Removed simulated network latency, delayed input and hit feedback, prediction replay and shot rewind. Old saved ping settings are ignored.',
      'A compact rotating radar shows visible contacts and expiring last-known positions, with zoom and visibility controls.',
      'Independent Kevlar, helmet and armor-condition controls for both sides and individual opponents.',
    ]},
    {id: 'presentation', title: 'Animation, audio & performance', items: [
      'Lazy native weapon gestures with stable anchors, phase-matched reloads and event-timed native weapon foley.',
      'Cover-aware directional audio, immediate hit-frame skeletal death physics and pooled Zeus electrical wires instead of a firearm flame.',
      'Fewer duplicate skeleton updates, compatible mesh batching, bounded caches, cached terrain routing and radar sizing fixes; shot math is unchanged.',
    ]},
    {id: 'performance', title: 'Frame rate & monitoring', items: [
      'Allocation-light cover rays, contributing-animation scheduling and memoized Duel setup reduce repeated CPU work.',
      'Fixed untracked dropped weapons accumulating across rounds; allocation-light corpse contacts and sleeping-pose reuse reduce post-kill CPU work.',
      'A toolbar FPS toggle and CPU-aware automatic pose sampling make performance easier to monitor and adapt without changing gameplay timing.',
    ]},
    {id: 'tracers', title: 'Shot feedback', items: [
      'Bullet tracers default to every round: a visible beam from the muzzle to where each shot lands, widening with distance and lasting about a third of a second.',
      'Settings > Game > Bullet tracers switches between every shot, CS2\'s per-weapon cadence and off. AI Duel bots keep CS2 cadence.',
    ]},
    {id: 'fullscreen', title: 'Fullscreen', items: [
      'The Fullscreen button works in AI Duel, and fullscreen shows only the game view. The Duel setup and drill coach panels return when fullscreen ends.',
    ]},
    {id: 'display', title: 'Resolution', items: [
      'Settings > Graphics > Resolution mirrors CS2 and defaults to 1920 x 1440, 4:3 stretched: the world and crosshair stretch to fill the view and the scene renders that many rows. The former Display aspect choice carries over.',
    ]},
    {id: 'crosshair', title: 'CS2 crosshair', items: [
      'Import reads your CS2 crosshair in both naming schemes: the pre-22 September cl_crosshairsize/gap/thickness units and the pixel-based cl_crosshair_length/_gap/_thickness, sized for the resolution in cs2_video.txt. Export writes the pixel-based names.',
      'Keys bound to console commands work in game: crosshair and colour cycling aliases, toggle and incrementvar, cl_crosshair_recoil, sensitivity, volume, viewmodel and the Duel radar zoom (cl_radar_scale).',
    ]},
    {id: 'aim-botz', title: 'Aim Botz', items: [
      'A new Aim Botz drill after the aim_botz workshop map: up to 16 bots that never shoot back stand at close, mixed or long range, some on ledges, and respawn at a new spot after each kill.',
      'Bots can stand still, strafe A-D or crouch. Headshot-only damage, respawn delay, timed or endless sessions, Kevlar/helmet and sv_infinite_ammo-style reserves are adjustable.',
      'The HUD tracks kills, accuracy and headshot rate; the Stats tab adds kills per minute, time per kill and headshot streaks, and keeps your recent sessions in this browser.',
    ]},
    {id: 'controls', title: 'Keybinds & CS2 configs', items: [
      'Settings > Keyboard / Mouse mirrors CS2\'s own page, extracted from the installed game: every bind section and option, with click-to-rebind for keys, mouse buttons and the wheel.',
      'Import autoexec.cfg and CS2\'s saved cs2_user_keys/convars files. Aliases, toggle scripts, +/- binds, exec chains, sensitivity, zoom sensitivity, duck/walk toggles and viewmodel FOV/offsets behave as in CS2; Export writes a matching .cfg.',
      'Range, AI Duel and the movement lessons follow your binds, including chorded mouse buttons. HUD hints and fullscreen shortcut protection use your keys; slot 3 cycles knife and Zeus as in CS2.',
    ]},
    {id: 'armory', title: 'Every skin unlocked', items: [
      'XP, levels, credits, milestones and the header donation link are gone. Every weapon finish, knife, glove and bot agent is unlocked.',
      'Loadout lists all finishes for the selected weapon; its Armory button opens knives, gloves, agents and achievements. Equipped items and earned achievements carry over.',
      'Achievements keep the combat, technique and training badges. Collection and level badges were removed with the unlocks.',
    ]},
    {id: 'frame-limit', title: 'Frame limit', items: [
      'Settings > Graphics > Frame limit measures your display and offers caps up to its refresh rate: Display refresh rate runs uncapped, so a 500 Hz monitor allows up to 500 FPS.',
    ]},
    {id: 'auto-reload', title: 'Auto reload', items: [
      'An empty magazine reloads by itself once the last shot\'s cycle ends, in the range, AI Duel and Aim Botz, as in CS2.',
    ]},
    {id: 'weapon-switch', title: 'Smooth weapon switching', items: [
      'Switching weapons no longer freezes: the loadout\'s first-person models are prepared in the background and stay on the GPU, so a switch never re-downloads, re-parses or recompiles a model.',
    ]},
    {id: 'input-latency', title: 'Faster shots', items: [
      'AI Duel and Aim Botz simulate a click on the next frame instead of waiting up to one 128 Hz tick (7.8 ms), and the view stays smooth while that tick runs ahead.',
    ]},
    {id: 'reflex', title: 'Fast Aim / Reflex', items: [
      'A new Fast Aim / Reflex drill after the workshop map: you stand on an island at ground level, and bots wait out of sight behind a ring of walls, then come at you through its gaps, strafing A-D, spamming crouch and edging closer.',
      'Kill each bot before it reaches the line around your island. One that gets there is counted and starts again, as on the map; bots never attack.',
      'Choose the gap distance, all eight gaps or the three in front, whether bots strafe or run straight at you, how they crouch, their weapon and respawn delay. Kills, accuracy and arrivals are tracked per session.',
    ]},
    {id: 'aim-redline', title: 'aim_redline', items: [
      'A new aim_redline drill: Aim Botz on BOT Reed\'s aim_redline workshop map. Bots stand around the warehouse floor, on the crate stacks and up on the catwalk, always in clear view, and respawn after each kill.',
      'The map\'s own collision, spawns and layout come from its workshop file. Until CS2\'s stock textures are imported, its surfaces are drawn in flat colours.',
      'Big maps stay fast: movement, bullets and sight lines only test the collision near them.',
    ]},
    {id: 'botz-movement', title: 'Aim Botz bot movement', items: [
      'Aim Botz and aim_redline bots can strafe A-D and close in, as in Fast Aim / Reflex: mostly sideways with short stops, edging toward you until about 6 m away.',
      'A new crouch option makes about half the bots spam crouch, at a person\'s pace.',
      'Bots on ledges, crates and the aim_redline catwalk move too: at an edge they slide along it or turn back, and never step off.',
    ]},
    {id: 'low-latency', title: 'Low-latency rendering', items: [
      'Settings > Graphics > Low-latency rendering, on by default, asks Chrome and Edge to show each frame without waiting for the page compositor, so the view follows the mouse about a frame sooner. It can tear, like V-Sync off.',
    ]},
    {id: 'defaults', title: 'New defaults', items: [
      'A first visit opens aim_redline with the AWP: three bots at long range strafe A-D and close in from the floor, respawn instantly and wear Kevlar without a helmet, and you never reload.',
      'Graphics start at High render quality with the FPS counter on, and the range\'s Ctrl+W protection starts off. Saved settings stay as they are.',
    ]},
    {id: 'input-timing', title: 'Input timing & handling', items: [
      'Mouse buttons and movement keys use their event time. Short strafes are preserved, clicks no longer advance the world into the future, and weapon cycles keep their fractional timing.',
      'Your movement predicts through the next frame using the same collision rules. Shots follow displayed target positions, with live armor and protection against hitting a previous bot life.',
      'First-person weapon animation follows every rendered frame. Simulation continues between capped draws, and your existing sensitivity, zoom and resolution stay intact.',
    ]},
    {id: 'native-reload', title: 'CS2 reload timing', items: [
      'AK-47, AWP, USP-S and Desert Eagle ammo now loads at the magazine insertion point measured in CS2. Firing still waits for the full reload.',
      'Switching away before insertion keeps the old ammo; switching afterward keeps the new magazine. Magazine weapons consume a whole spare when reloading, including partial reloads.',
    ]},
    {id: 'native-scope', title: 'CS2 scope transitions', items: [
      'Scopes now follow the zoom curve and weapon-specific timings verified in native CS2. Sniper scope-out and automatic bolt-action rescope use their distinct transitions.',
      'Mouse sensitivity follows the changing scope view. Quickscoping no longer waits for the visual zoom to finish, and repeat zoom observes the separate secondary-fire cooldown.',
    ]},
    {id: 'native-recovery', title: 'Consistent recoil recovery', items: [
      'Recoil now follows the native recovery cache and fractional-time rotation curve, so frequent mouse input cannot change the spray or tapping recovery.',
      'Carried recoil matches the recorded CS2 AK tap/spray sequence. Slow-firing weapons settle at the native small-angle cutoff, and spray previews use the same recovery as live shots.',
    ]},
    {id: 'native-hitboxes', title: 'Hits follow animated targets', items: [
      'Player bullets and Zeus in AI Duel, Aim Botz, Reflex and aim_redline now use CS2\'s nineteen bone-bound hit shapes on the pose shown on screen, including turned heads, crouches, hands and feet.',
      'Armor, cover and respawn checks remain current. Native neck hits share chest damage and Kevlar protection; missing skeletons keep the existing fallback.',
    ]},
    {id: 'native-camera-kick', title: 'Native shot camera kick', items: [
      'Each shot now adds CS2’s immediate camera kick, which decays separately from the slower aim recoil in the range, AI Duel and Aim Botz.',
      'Camera kick follows the player across weapon switches and updates every rendered frame. Physical shot direction, sensitivity and recoil-follow guidance remain separate.',
      'Verified against 69 native arithmetic samples and all 14 camera anchors in an offline AK tapping and spray recording.',
    ]},
    {id: 'native-landing-camera', title: 'Landing camera feedback', items: [
      'Normal jumps now produce CS2’s brief downward camera dip on landing, without changing your aim or bullet direction.',
      'The dry-ground pitch threshold and decay are verified against native arithmetic and a recorded jump. Small step-downs stay steady.',
    ]},
    {id: 'native-damage-camera', title: 'Damage camera response', items: [
      'Taking damage now uses the verified native camera scale on pitch, yaw and roll, reducing exaggerated visual flinch while retaining physical aim punch.',
    ]},
    {id:'native-shot-effects',title:'Muzzle flashes & tracers',items:[
      'Native-texture flames, a brief glow and drifting smoke replace the single fixed flash; additive textures now preserve their linear-light brightness.',
      'CS2-style tracers use the installed trail/rope families, weapon cadence and distance-dependent timing. Hits still register immediately.',
      'CS2 effects are the new default. Explicitly saved every-shot practice tracers and Off remain unchanged.',
    ]},
    {id:'viewmodel-handling',title:'Weapon presentation',items:[
      'Stretched resolutions now stretch the weapon and arms with the world. Animated barrels keep their projected tracer alignment.',
      'Native firing clips no longer receive an extra procedural shot kick. AWP and SSG animations use their authored clock alongside bolt sounds; firing cooldowns are unchanged.',
    ]},
    {id:'native-map-materials',title:'Textured aim_redline',items:[
      'Rebuilt aim_redline with the installed CS2 materials: concrete, brick, metal, crates and props now use their textures. Collision and spawns are unchanged.',
    ]},
    {id:'surface-feedback',title:'Impact & action feedback',items:[
      'Surface-aligned concrete, metal, wood and glass bullet marks use decoded native textures and bounded pools.',
      'Long frames retain each shell insertion and reload-completion deadline instead of assigning all events the end-of-frame time.',
      'M4A4 ammo now enters on the native insertion marker, including empty reloads; switching away after insertion keeps the new magazine.',
    ]},
    {id:'strafe-transitions',title:'Opponent movement presentation',items:[
      'Direction changes blend between locomotion clips over a short transition. Crouch amount, movement physics and displayed-skeleton hitboxes stay synchronized.',
    ]},
    {id:'frame-time-diagnostics',title:'Frame-time diagnostics',items:[
      'The FPS monitor shows p95 gameplay frame intervals; its tooltip adds p99, worst interval and CPU work.',
      'Click the monitor after pausing to save recent frame timings for comparison on your own PC. These measurements do not represent physical input latency.',
    ]},
    {id:'native-held-reload',title:'Native reload timing',items:[
      'Holding reload now waits 200 ms and slows only the animation’s marked section. Releasing reload prevents silence from restarting during that reload.',
      'Magazine insertion uses installed weapon markers, including separate empty-pistol reloads; ammo remains available after switching away past insertion.',
      'Reload sounds and opponent gestures follow animation progress through speed changes. Fresh native M4A4 recordings verify tap, hold and release behavior.',
    ]},
    {id: 'native-map-lighting', title: 'aim_redline lighting and materials', items: [
      'Native baked lighting and skylight shadows bring back the warm floor and walls, contact shading and coloured light around the hall.',
      'Restored container logos, glowing lamps and transparent fences; corrected the texture coordinates on shipping crates and the tint on roof beams.',
    ]},
    {id: 'native-floor-decals', title: 'Floor decal repair', items: [
      'Fixed opaque, floating floor-marking rectangles in aim_redline. Native transparency is restored and the markings sit on the floor with matching baked lighting.',
    ]},
    {id: 'ui-foundation', title: 'New interface foundation', items: [
      'Self-hosted Barlow and Rajdhani fonts, charcoal panels, squared controls and consistent keyboard focus styling from the new UI designs.',
      'Shared settings controls preserve saved values, labels and number-field validation. The recovery screen now has its own working styles.',
    ]},
    {id: 'ui-hud', title: 'CS2-style corner HUD', items: [
      'Scores and timers now sit at the top, with health or accuracy at bottom left, ammo at bottom right, and weapon silhouettes along the edge.',
      'HUD values stay visible above the scope. FPS lives at top left; bot counts, rep feedback and touch controls adapt to smaller views.',
      'Inspect and scope controls are reachable in the range. Reload no longer starts the paused range through its HUD button.',
    ]},
    {id: 'ui-settings', title: 'Full-screen settings', items: [
      'Settings now has separate Game, Video, Crosshair, Keyboard / Mouse and Audio & Data tabs, with focused-setting help and a larger crosshair preview.',
      'Saved controls, config imports and exports remain available. Restore defaults keeps the current drill and loadout; menus fit narrow screens.',
      'Dynamic crosshair movement now inherits the engine offset correctly. Weapon audio can be tested from any drill.',
    ]},
    {id: 'ui-play', title: 'Play setup and fullscreen menus', items: [
      'Play opens on your last drill, with category cards for all eleven drills, setup controls, loadout shortcuts and GO.',
      'Escape returns to Play with Resume and New Session. Menus remain visible in fullscreen and keep the current scene mounted.',
      'Bot and duel configurations retain their existing saves. Settings, sound, FPS, fullscreen, the tutorial and history remain reachable from the menu.',
    ]},
    {id: 'ui-loadout', title: 'Full-screen loadout', items: [
      'Choose separate primary and sidearm slots, browse weapon categories and inspect a large finish preview with game-derived weapon stats.',
      'Every finish, knife, glove and agent remains unlocked, with selected finishes saved between visits. The Armory and achievements stay available.',
    ]},
    {id: 'ui-home-results', title: 'Home and session results', items: [
      'Home shows your equipped agent, current drill, recent sessions and the latest changes. Launch still opens Play on your last drill.',
      'Session history brings range replays, Aim Botz, Reflex, aim_redline and AI Duel together with their existing exports and feedback.',
      'Timed practice opens a full Results screen with the completed scores, coaching, setup and New Session. Pointer capture waits no longer let an intermediate ready report cancel the start.',
    ]},
    {id: 'ui-kill-feed', title: 'Kill feed and final UI details', items: [
      'A compact kill feed shows the attacker, victim, weapon and headshots from combat events. It keeps five recent kills, fades them out and clears on a new session.',
      'Removed the crouch and browser-shortcut reminder from gameplay. Shortcut protection and config-import feedback remain available in setup and settings.',
      'Video settings can export recent frame timings. Hearing practice has a Back to Play button, and the menus support touch and keyboard navigation.',
    ]},
    {id: 'ui-navigation-polish', title: 'Equipment shortcuts and drill setup', items: [
      'Home and Play equipment shortcuts open the matching Loadout slot. Loadout includes every weapon, and navigation stays available in Loadout and Session with larger touch targets.',
      'Restore drill defaults resets practice controls while keeping your mouse, video and loadout settings. Home, Play and Results show the actual setup, and Results marks the completed session in history.',
      'Reload progress follows the existing weapon timing. The kill feed shows newest events first, highlights your kills and deaths, and respects reduced-motion preferences.',
    ]},
    {id: 'native-movement-rules', title: 'Movement and trigger rules from the server code', items: [
      'Ground speed is clamped to the current max speed every tick, as in the native WalkMove: walking, crouching or being tagged at full sprint cuts speed at once instead of bleeding it off through friction.',
      'A jump cannot start faster than 1.1x the weapon speed, and a bunnyhop only restores pre-landing speed when it exceeded that max.',
      'Duel no longer fires a buffered click: like the range and the game, a shot fires at readiness only while the trigger is still held, and a released tap during a shell reload neither interrupts it nor queues a shot. Friction, air acceleration, crouch rates, accuracy decay and recoil-index reset were read from the installed server build and already matched.',
    ]},
    {id: 'native-landing-accuracy', title: 'Landing inaccuracy and whole-number damage', items: [
      'Landing adds the weapon\'s inaccuracy_land times the landing speed to the accuracy penalty, as the server\'s weapon landing hook does; a normal jump lands with about half a jump\'s inaccuracy that recovers over the usual time.',
      'Every hit now deals whole health and armor points, truncated per hit like the game HUD: an AK-47 chest hit on Kevlar does 27 and strips 4 armor instead of 27.9 shown as 28.',
      'Bullet spread sampling (draw order, uniform radii, R8 and Negev transforms, shotgun pattern indexing and the per-pellet rules) was read from the server build and already matched.',
    ]},
    {id: 'dynamic-crosshair', title: 'Dynamic crosshair from the accuracy cone', items: [
      'With the dynamic crosshair on, the gap now follows the live accuracy cone (accumulated penalty, movement, air time, landing and spread) projected to the screen at the current field of view, as the game HUD does, instead of a speed-based guess.',
      'Checked against the CS2 client (build 2000930): the game projects the cone the same way in screen pixels, then eases the offset into a soft limit (cl_crosshair_dynamic_spread_limit + 64 px, 319 by default) and truncates it to whole pixels. The trainer now does the same.',
    ]},
    {id: 'deathmatch', title: 'Deathmatch on aim_redline', items: [
      'A new drill, Deathmatch: aim_redline, plays AI Duel opponents on the imported map without rounds. You spawn on the T side and the bots on the CT side; whoever dies respawns on their own side after the respawn delay, at a spawn the other side cannot see, and kills and deaths keep counting.',
      'The bot count, FACEIT level, behavior, weapons, health and armor come from its own setup panel (saved separately from AI Duel), with a 1-10 s respawn delay.',
      'Bots on the imported map route around the collision boxes toward what they see or hear, and roam the warehouse otherwise; the navigation grid now caches obstacles per map so routes cost a fraction of a millisecond.',
    ]},
    {id: 'play-fullscreen-exit', title: 'Exit fullscreen from Play', items: [
      'The Play footer shows an Exit fullscreen button while fullscreen is on, and the top-bar fullscreen control now reads Exit fullscreen with a matching icon instead of a one-way Fullscreen button.',
    ]},
    {id: 'deathmatch-ammo', title: 'Ammo mode in Deathmatch', items: [
      'The Deathmatch setup has the Ammo selection from Aim Botz: Normal reserves, Infinite reserve (you still reload but never run dry, sv_infinite_ammo 2) or Never reload (sv_infinite_ammo 1). It applies to you only; the bots keep normal magazines and their reload windows.',
    ]},
    {id: 'spawn-unstick', title: 'Deathmatch spawns never start stuck', items: [
      'A spawn whose hull would start inside the imported map\'s collision is nudged to the nearest free spot, as CS2\'s unstick does. The 10 cm stair clip at the foot of aim_redline\'s stairs overlapped the T spawn there, so you could not move after respawning on it.',
    ]},
    {id: 'native-audio-mix', title: 'Sound levels from the CS2 mixer', items: [
      'Every imported sound now carries its CS2 mix group and level (Weapons 0.6, Footsteps 0.8, hit feedback 1.0, bullet impacts 0.3, foley 1.0), and your own shots, steps and hit sounds use the game\'s distance curve at their native offsets. Hit confirmations and the helmet dink are about 5 dB louder relative to your gunshot, as in the game; your gunshot is about 2.5 dB quieter.',
      'Enemy gunshots add CS2\'s distant layer (its own samples, level and curve) beyond about 20 m, and sounds the game varies in pitch now vary the same way.',
    ]},
    {id: 'pop-mode', title: 'Pop: a Refrag-style aim warm-up', items: [
      'A new Aim warm-up drill, Pop: bright balls float on a dark wall ahead of you, each shot pops the first ball it crosses and a new one appears elsewhere. Recoil and spread apply as in CS2, misses mark the wall, and the HUD counts pops, hit rate and pops per minute; a pause records the session.',
      'Its setup sets the ball size (8-80 cm), how many float at once (1-12), the minimum space between them, the distance from you (3-40 m) and the ball colour, from presets or any colour.',
      'Popping a ball plays a synthesized pop, a short downward bloop with a click, on top of the shot.',
    ]},
    {id: 'pop-ammo-sound', title: 'Pop: ammo mode and hit sound', items: [
      'Pop never reloads by default: its setup has an Ammo mode (Never reload, Infinite reserve, Normal reserves), and with Never reload a held trigger keeps firing.',
      'Its Hit sound is now a Battlefield-style hitmarker, synthesized in the trainer (a 3.2 kHz tick with a click, not the game\'s file); the pop stays as the alternative.',
    ]},
    {id: 'pop-quiet', title: 'Pop: your hitmarker, quiet options and a master volume', items: [
      'Pop\'s hit sound is now the hitmarker file you provided; the synthesized hitmarker and the pop stay in the Hit sound list.',
      'Three Pop-only switches in its setup: Mute gun sound (the hit sound stays), Hide bullet impacts (no miss marks on the wall) and Hide HUD (only the crosshair and the hit flash stay over the view).',
      'A master volume slider sits in the top bar next to mute on every screen; it is the same level as the Audio setting, every sound goes through it, and unmuting restores the level you had.',
    ]},
    {id: 'client-crosshair-zoom', title: 'Crosshair pixels and scoped sensitivity from the CS2 client', items: [
      'Crosshair geometry now follows the client\'s draw code: the gap is the distance from the centre to a bar\'s inner edge whatever the thickness (the old one-pixel correction for odd thicknesses is gone), bars and the dot sit on whole pixels with an odd thickness\'s extra pixel before the centre line, a negative gap draws as zero, and a crosshair authored at another screen height is rescaled the way the game does it (rounded, at least one pixel).',
      'Scoped sensitivity uses the larger of the current and the target field of view: zooming in still follows the transition, zooming out returns to full sensitivity the moment it starts, as in the game.',
      'Checked and left alone: the game\'s viewmodel graphs hold no movement bob or sway, only draw, fire, reload, inspect, idle and settle clips, so the weapon stays still while you move, as it already did here.',
    ]},
    {id: 'server-tick-fire', title: 'Shots on the server\'s ticks, from the CS2 server and its demos', items: [
      'Held-trigger shots now land on the game\'s 64 Hz ticks while their schedule stays exact, as the recorded CS2 demos show: an AK spray alternates 6 and 7 ticks between shots at exactly ten shots a second on average. The click itself still fires at its own moment, and a trigger held through a reload, a deploy, a pump or the R8 windup fires on the first tick after it.',
      'Walking while scoped at the second zoom level accelerates with the weapon\'s scale instead of the walking factor, as the server does. Subtick movement and bullet penetration were read from the server and already matched.',
    ]},
    {id: 'bots-hit-reactions', title: 'Bots flinch, bleed and fall like the game\'s', items: [
      'Bots play CS2\'s own flinch animations when hit: the clip matches the body part and the side the shot came from, in the rifle, pistol or knife family, and repeated hits restart it.',
      'Deaths are a real fall: the body is solved as a jointed rig from the pose it died in, pushed by the shot, with knee, elbow, hip and neck limits, and it topples, lands and lies still in about a second. Before, the model scrunched into a seated heap.',
      'A burst of blood marks every hit on a bot as feedback, oriented by the bullet and gone in half a second. Nothing sticks to walls or floors.',
    ]},
    {id: 'deathmatch-protection-fullscreen', title: 'Spawn protection and fullscreen on entry', items: [
      'Deathmatch gives you the game\'s spawn protection (4 s by default, adjustable in the setup): bot hits do nothing until it ends or you attack, and the HUD counts it down. Bots get none, so a fresh spawn is a fair target.',
      'Settings > Browser has Fullscreen when you enter, on by default: entering or resuming a drill takes the browser fullscreen, and pausing keeps it.',
    ]},
    {id: 'native-movement-integration', title: 'Movement between input and position', items: [
      'Ground and air movement now split acceleration around the move in the order verified in the CS2 server, improving starts, stops and stance changes without changing the speed constants.',
      'Bunnyhops restore pre-landing momentum only above the weapon speed cap and preserve new air-strafe gain.',
    ]},
    {id: 'held-trigger-continuity', title: 'Hold fire through weapon changes', items: [
      'In the range, holding fire through a reload or weapon draw now fires when the weapon becomes ready. Pressing during those actions works too; releasing before readiness cancels the shot.',
      'Configured practice bursts still stop at their selected length, and pause or reset clears held input.',
    ]},
    {id: 'native-r8-windup', title: 'Verified revolver windup', items: [
      'The R8 primary trigger now winds up for the native thirteen server ticks (203.125 ms), replacing the 200 ms estimate in both engines.',
    ]},
    {id: 'native-follow-recoil', title: 'Follow recoil on the rendered frame', items: [
      'Follow recoil and range guides now use the same recoil sample as the camera on every rendered frame, removing up to four pixels of stale recoil in the measured AK spray.',
      'The follow crosshair uses the client\'s pixel snapping and center deadband; damage moves the camera without being added to the crosshair\'s target direction.',
    ]},
    {id: 'native-aug-reload', title: 'Current CS2 AUG reload', items: [
      'The AUG reload now unlocks at 3.2 seconds and inserts ammo at 1.4 seconds, matching the installed game instead of the older 3.767/1.567-second timings.',
      'Both AUG viewmodel variants and their reload sounds were rebuilt from the same current animation, keeping the magazine motion, ammo counter and foley aligned.',
      'A fresh comparison checked every weapon\'s imported primary/alternate stats; the AUG reload was the only parameter change found.',
    ]},
    {id: 'native-air-duck-camera', title: 'Recorded jump and crouch response', items: [
      'Standing jumps now use the measured launch velocity. Crouching in midair shifts the collision origin by nine Source units, correcting the extra jump height.',
      'The crouch camera now follows the recorded eye and origin offsets, including its short return after the standing hull is restored.',
    ]},
    {id: 'native-scheduled-recoil', title: 'Recoil at the scheduled shot time', items: [
      'Held-fire recoil now starts at each shot’s exact schedule and decays through its processing tick. Fresh AK recordings reduced the measured recoil error from 0.338 degrees to less than 0.000003 degrees.',
      'Bullets and next-shot guides sample the same scheduled recoil; firing cadence is unchanged.',
    ]},
    {id: 'native-r8-charge-mount', title: 'R8 charge animation alignment', items: [
      'The R8 now keeps its hands on the grip while charging. Both model variants combine the native charge motion with its firing-start pose and preserve the weapon attachment through charge, fire and cancellation.',
    ]},
    {id: 'native-accuracy-phase', title: 'Accuracy recovery between shots', items: [
      'Firing accuracy and recoil-index recovery now follow the recorded CS2 update timing in both the range and duel. Scope changes preserve accumulated inaccuracy, and magazine reloads apply the native recoil-index changes.',
      'Native instruction checks and recorded tick replays cover the correction; scheduled aim-punch timing is preserved.',
    ]},
    {id: 'native-footstep-cadence', title: 'Footstep timing while running', items: [
      'Running footsteps now follow the native movement timer in both the range and duel. AK and AWP steps are about 406 ms apart, and knife steps about 313 ms apart, correcting the faster distance-based cadence.',
      'Walking and crouching stay quiet; stopping resets the countdown and slow movement preserves it.',
    ]},
    {id: 'native-viewmodel-recoil', title: 'Weapon recoil motion', items: [
      'Weapon recoil now uses the measured native rotation in range and duel, including its change in direction when aiming up or down.',
      'Damage punch also moves the first-person weapon in Duel. Bullet directions and weapon accuracy remain separate from this visual motion.',
    ]},
    {id: 'native-viewmodel-air', title: 'Airborne weapon motion', items: [
      'Weapons now ease downward and tilt on takeoff, then recover on landing using the native per-frame air transition.',
      'Range and Duel share the measured world-space motion, including steep aim and recoil.',
    ]},
    {id: 'native-shell-interruption', title: 'Interrupting a shotgun reload', items: [
      'When a Nova, XM1014 or Sawed-Off reload starts with shells still loaded, firing now respects the native initial attack lock and cancels the reload directly once ready.',
      'A short tap after readiness fires immediately. A tap released before readiness keeps the reload running in Range and Duel.',
    ]},
    {id: 'native-ak-reload-clock', title: 'AK reload motion', items: [
      'AK-47 reload motion now plays at its authored speed, while magazine insertion and firing readiness keep their existing timing.',
    ]},
    {id: 'native-draw-clock', title: 'Weapon draw motion', items: [
      'AK-47, AWP, Nova and XM1014 draw motion now keeps its authored speed when a model finishes loading after the weapon switch.',
    ]},
    {id: 'native-common-reload-input', title: 'Reload input timing', items: [
      'AK, M4s, AWP, Glock, USP-S and Desert Eagle reloads now respect the firing cycle: early taps are dropped, while holding reload retries when ready.',
    ]},
    {id: 'native-duck-accuracy-flag', title: 'Crouch accuracy', items: [
      'Accuracy now follows the native crouch stance: it begins at full crouch and remains active through the first part of standing up.',
    ]},
    {id: 'native-common-draw-clock', title: 'Rifle and pistol draw motion', items: [
      'M4 and common pistol draw animations now keep their authored speed when a model finishes loading after a weapon switch.',
    ]},
    {id: 'native-deagle-reload-events', title: 'Deagle reload timing', items: [
      'Deagle magazine-removal audio now follows current CS2 timing, and held reloads retain the full native silent window.',
    ]},
    {id: 'native-glock-attack-clocks', title: 'Glock firing and mode switching', items: [
      'Switching Glock fire mode allows an immediate shot. Firing and pending burst rounds delay the next mode switch consistently in Range and Duel.',
    ]},
    {id: 'native-awp-rescope-clock', title: 'AWP scope recovery', items: [
      'Queued AWP shots keep scope recovery aligned with their firing schedule.',
      'Automatic rescoping checks firing readiness and remaining ammo, and starts its camera transition when processed.',
    ]},
    {id: 'native-awp-input-priority', title: 'AWP overlapping inputs', items: [
      'Ready AWP primary input takes priority over zoom, including a held trigger after bolt recovery.',
      'Repeat zoom keeps its existing preference and resumes on a later eligible input after releasing primary.',
    ]},
    {id: 'native-ground-friction', title: 'Stopping and first-shot accuracy', items: [
      'Ground stopping carries CS2’s friction state across movement segments, correcting the last movement-accuracy step after releasing a strafe.',
      'Counter-strafing accounts for unused braking and the native stop rule. Range, Duel and movement lessons share the same calculation.',
    ]},
    {id: 'native-awp-walking', title: 'AWP scoped movement', items: [
      'AWP walking uses the native acceleration at both zoom levels, including movement displayed between simulation updates.',
    ]},
    {id: 'native-ground-timing', title: 'Acceleration and stopping', items: [
      'Player acceleration, release braking and counter-strafing now keep CS2 movement timing across simulation and display updates.',
      'AWP scope recovery preserves movement already in progress; the movement lessons use the same timing as the range.',
    ]},
    {id: 'pop-spray-peek', title: 'Pop: sprays, peeking and looks', items: [
      'Hits to pop (1-10) keeps a ball up through a spray: every bullet that crosses it counts as a hit and dims it, and it bursts on the last one. HIT RATE and MISS count hits; POPS counts bursts.',
      'A peek wall (off, peek out to the left or right) stands 1.5 m ahead with its edge just past your shoulder; it stops bullets and movement, and the balls are centred on your peek line.',
      'Background color behind the balls, with presets, shown unlit so it matches the picked color. The entrance benches are hidden in Pop.',
    ]},
    {id: 'pop-respawn-delay', title: 'Pop: ball respawn delay', items: [
      'Ball respawn delay (0-5 s): a popped ball\'s replacement waits that long before it appears, so the field thins out while you clear it. 0 keeps the instant respawn.',
    ]},
    {id: 'pop-moving-balls', title: 'Pop: moving balls, two-sided cover and the respawn pad', items: [
      'Ball movement per axis: speed, range each way from where the ball appeared, and sudden direction changes per second. Balls turn back at the ends of their range and the field, bounce off each other, and stay still at 0.',
      'Peek wall "Both sides": a 1.6 m pillar straight ahead with a marked edge on each side, so you can step out left or right; the balls stay centred.',
      'Ball respawn "When you step on the pad behind cover": popped balls wait until you step onto the ring at your spawn point, which lights up while balls are waiting.',
    ]},
    {id: 'pop-wall-width', title: 'Pop: peek wall width', items: [
      'Peek wall width (0.6-8 m): a one-sided wall keeps its edge past your shoulder and runs that wide the other way; the pillar is that wide, centred.',
      'You start, and the respawn pad sits, centred behind the wall instead of at its edge, so every peek starts from cover.',
    ]},
    {id: 'pop-move-chance', title: 'Pop: mixed moving and still balls', items: [
      'Chance a ball moves (default 50%): each ball that appears rolls once whether it moves with the configured motion or stays still, so a field can mix moving and static balls.',
    ]},
    {id: 'blitz-ancient', title: 'Blitz on Ancient', items: [
      'A new Blitz tab with its first drill, Blitz: Ancient, after Refrag\'s Blitz. Valve\'s de_ancient is imported from the installed game; you stand at one of its arenas while up to five swingers wait out of sight around you, then swing into view one after another from different angles. Clear them and the next arena loads; die and the arena repeats.',
      'Arenas and swingers come from the map\'s own geometry: positions with peeks from at least four directions, spread 10 m apart, each swinger a hidden hold spot and a visible peek spot 5-30 m away.',
      'Refrag\'s commands as settings: .easy/.normal/.hard or a custom level, .smart, .presets bot loadouts, .noprimary, .reaction and .repeekreaction, .aimoffset, .hs, .swingers, arena order and start (.n/.p), .repeat and .autoskip.',
    ]},
    {id: 'duel-aggressive-bots', title: 'Aggressive duel bots', items: [
      'Aggressive bots never hold: they peek as soon as they reach an angle, chase the last place they saw you after a burst loses its target, and sweep the forward crates and lane edges within 1.5 s of losing contact instead of waiting at cover.',
    ]},
    {id: 'cs2-aim-settings', title: 'CS2 mouse and display settings', items: [
      'CS2 config import now applies video resolution and aspect ratio, including custom modes, alongside crosshair scale.',
      'Custom mouse-axis coefficients, vertical sensitivity scaling and axis inversions carry through import, aiming and config export in Range and Duel.',
      'Video settings explain how graphics quality can lower actual rendering resolution while preserving sensitivity and field of view.',
    ]},
    {id: 'character-death-falls', title: 'Character death falls', items: [
      'Characters tip in the shot direction with their torso intact, controlled leg bending and a head that follows the neck, replacing the inward collapse.',
      'Falls preserve the current crouch and movement, contact floors and props, and settle without lingering motion.',
    ]},
    {id: 'character-body-collision', title: 'Body collision during falls', items: [
      'Solid collision volumes along the torso, arms, hands and legs keep body parts apart as a character falls and comes to rest.',
    ]},
    {id: 'character-joint-bending', title: 'Natural death poses', items: [
      'Knees and elbows keep their natural bend direction during death falls, with linked bone rotations that prevent sideways twisting.',
    ]},
    {id: 'blitz-refrag-ancient', title: 'Ancient Blitz sets', items: [
      'Ancient now uses all 38 arenas and 190 enemy placements captured from Refrag’s BLITZ 2.0 set, replacing the generated arenas.',
      'Player and enemy facing, arena names and order, left/right/forward swings and widest-swing targets follow the authored set.',
      'Refined collision in two tight passages, improved spawn settling, and let overlapping swingers move independently.',
    ]},
    {id: 'ancient-map-lighting', title: 'Ancient textures & lighting', items: [
      'Restored Ancient’s baked lighting and sunlight, corrected surface texture coordinates and foliage colours, and sharpened textures viewed at an angle.',
    ]},
    {id: 'pop-pad-options', title: 'Pop: respawn pad size, colour and trigger sound', items: [
      'The respawn pad is now a filled rectangle on the floor in a colour you pick, with Pad width (across) and Pad depth (toward the wall) sliders from 0.3 to 3 m; it lights up while popped balls wait and flashes as they come back.',
      'Pad trigger sound: a chime (default), your hitmarker file, the pop, or off, played the moment stepping onto the pad brings the balls back.',
    ]},
    {id: 'pop-wallbang', title: 'Pop: wallbang the peek wall', items: [
      'Wallbang through the wall lets bullets through the peek wall by CS2\'s penetration rules: the weapon, the wall\'s material (wood, concrete or metal) and how much wall the shot crosses decide what comes out the far side. Wood lets every gun through; at that thickness concrete and metal stop everything but the AWP, SSG 08, SCAR-20, G3SG1, Deagle and R8.',
      'Balls the wall hides show faintly through it (See balls through the wall). A ball reached through the wall reads WALLBANG POP or WALLBANG HIT, and a shot the wall swallows reads BLOCKED.',
    ]},
    {id: 'pop-presets', title: 'Pop: presets', items: [
      'Pop has presets for the balls and the environment. Nine ready-made setups (classic warm-up, head-sized balls, long range flicks, spray control, pistol heads, strafing balls, peek and pop, and two wallbang drills) load from the Presets list at the top of the Pop settings, and they keep your colours.',
      'Save the current setup under your own name, then update, rename or delete it later. Saved presets keep the colours too, stay in this browser, and never include your ammo, sound or HUD options.',
      'A preset can be tied to a weapon: loading it equips that weapon, as the long range, spray control, pistol and concrete wallbang presets do. Tick Tie to my current weapon when you save your own.',
    ]},
    {id: 'pop-specific-modes', title: 'Pop: Precision, Wide Flicks and Microshot', items: [
      'Choose a dedicated mode within Pop: a tiny target on a tall Precision panel, alternating single-target Wide Flicks, or a square Microshot target in a compact panel.',
      'Tune target size, distance, hits and respawn delay, and save the mode in a preset. Your weapon, colours, ammo, sound and HUD preferences carry across modes; Classic Pop keeps its full set of controls.',
    ]},
    {id: 'pop-center-return', title: 'Pop: center, moving dot, center', items: [
      'The first Pop submode is now Center Return: aim at its fixed center dot to release a moving dot from either side, shoot it, then recenter before the next rep. The center marker needs no shot and awards no points.',
      'Target speed controls the crossing pace. Escaped targets also return the drill to its center step; the HUD shows which step is active.',
    ]},
    {id: 'pop-microshot-clusters', title: 'Microshot: clear the rectangle', items: [
      'Microshot now places several closely spaced dots inside a green rectangle. Pop every dot in any order before the rectangle moves to a new position with a fresh group.',
      'Choose 1–12 dots, rectangle width and height, and a delay between groups. The HUD shows dots remaining and rectangles cleared; your setup saves in Pop presets.',
    ]},
    {id: 'pop-micro-flicks', title: 'Micro Flicks: short hops around center', items: [
      'The former Wide Flicks mode is now Micro Flicks: one dot starts at center, then hops a short distance in a random direction after each pop. It stays still until hit and always remains near the fixed starting center.',
      'Adjust jump distance and center radius, and save them in Pop presets. Hops turn inward at the boundary; a new session starts at center again.',
    ]},
    {id: 'pop-flick-travel', title: 'Micro Flicks: visible movement', items: [
      'The same dot now travels smoothly to its next position after a hit, staying visible throughout the move. It stops at the destination, and its hit area follows it while moving.',
      'Movement delay keeps the dot visible before it moves. The short distance and fixed center limit still apply.',
    ]},
    {id: 'pop-direction-calibration', title: 'Pop: Direction Calibration', items: [
      'Flick from a center dot to targets in 16 directions at three sizes. Each flick records your reaction, where your first movement landed and the corrections that followed.',
      'Results show where your flicks land in every direction with 95% intervals, fit a right/left/up/down profile with rotation, and say how much of your directional error it can fix.',
      'Apply the profile in SprayLab at any strength, check it with a blind A/B test, and copy it as Raw Accel settings to use in CS2.',
    ]},
    {id: 'pop-direction-companion', title: 'Direction Calibration: use it in CS2', items: [
      'SprayLab Direction, a Windows companion with a window and a tray icon in SprayLab\'s look, writes your downloaded profile into Raw Accel on top of your own settings and puts them back when you switch it off.',
      'A hotkey switches it in game, it can stay on only while CS2 runs, and it can start with Windows in the tray; spraylab-direction-cli does the same from a terminal.',
      'The gap report now says when the four-direction profile already gets all of the improvement, and the CS2 section explains combining the profile with your own Raw Accel settings.',
    ]},
    {id: 'pop-moving-exercises', title: 'Pop: Floating Heads, Pasu Micro and DriftTS', items: [
      'Floating Heads adds horizontal strafes with gentle bobbing. Pasu Micro adds diagonal targets that change direction. DriftTS adds held-fire tracking on targets that accelerate and slow down.',
      'Adjust count, speed, center radius, bobbing or direction changes, and save each setup as a preset. All three support 3D balls.',
    ]},
    {id: 'pop-close-pairs-pokeball', title: 'Pop: Close Pairs and Pokeball', items: [
      'Close Pairs keeps two small dots close together near center. Clear a dot and its replacement appears beside the survivor.',
      'Pokeball uses continuous held-fire aim. Settle on each dot until it clears, with adjustable hold time, on-target accuracy and saved presets.',
    ]},
    {id: 'pop-3d-balls', title: 'Pop: shaded 3D balls', items: [
      'Turn on 3D balls for shaded spheres with highlights. The option works in every Pop mode and saves with your presets.',
    ]},
    {id: 'aim-report', title: 'Aim report for every mode', items: [
      'A new Aim tab reports on your aim after any mode: your time to hit and where it goes (reaction, first movement, adjusting, waiting on target), where first movements land by flick size, and your crosshair placement.',
      'It checks shooting while moving: shots fired standing, after a stop, moving or in the air with their hit rates, whether you stopped with the opposite key or by letting go, and whether you fired before you were accurate.',
      'It also measures your clicks, gives up to three tips from the numbers, compares with your last session in the same mode and keeps the latest 60 reports in this browser.',
    ]},
    {id: 'aim-report-directions', title: 'One aim report, more metrics, downloads', items: [
      'Direction Calibration\'s results now live in the Aim tab with the rest of your aim report: the direction chart, the fitted profile, the blind A/B test and the Raw Accel export.',
      'New metrics: throughput, first-movement speed, consistency, first half against second half, flicks by direction, hits by shot in a spray, why shots missed, crouched and walking shots, and stops from strafing left against right.',
      'Download a report as a page you can open, print or share, or as data.',
    ]},
    {id: 'direction-calibration-everywhere', title: 'Direction calibration in every mode', items: [
      'Pop\'s Direction Calibration exercise is gone: every mode now adds the flicks that measure your aim cleanly, after recoil has settled and with the crosshair on the target when you hit it.',
      'The Aim tab has two views: Session report, and Direction calibration with the direction chart, the fitted profile, the blind A/B test and the Raw Accel export.',
      'Record calibration flicks switches the recording on or off; the blind A/B test now runs in every mode too.',
    ]},
    {id: 'pop-ramp', title: 'Pop: a ramp for counter-strafing', items: [
      'Turn on Ramp in the Pop settings to start on a ramp and practise diagonal counter-strafing (W+D, W+A, S+D, S+A, then the opposite keys) on a slope. It works in every Pop mode.',
      'Tune its angle (3 to 40 degrees), length and width, whether it rises toward the balls, away from them or to your left or right, and where on it you start. The ramp saves with your own presets.',
      'You walk, strafe and stop with the same ground movement as everywhere else, so only your height changes. The balls hang at your starting eye height, bullets cannot pass through the ramp, and stepping off its edge drops you to the floor.',
    ]},
    {id: 'pop-ramp-platform', title: 'Pop: a platform with four ramps', items: [
      'Ramp now starts as a small platform with a ramp down each of its four sides, and you start in the middle of it. Pick One ramp under Ramp layout for the single ramp.',
      'Set the angle, the length of the ramps and the size of the platform. Counter-strafe on the flat top, run down any of the four ramps, or come back up one from any direction.',
      'You drop to the floor off a ramp\'s side or past a corner of the platform. The lines on the ramps are now part of the surface itself, so they show from any angle.',
    ]},
    {id: 'silent-reload-mode', title: 'Silent Reload Mode, as in CS2\'s October update', items: [
      'Settings > Keyboard & Mouse has CS2\'s new Silent Reload Mode. With Toggle, a silent reload keeps going after you let go of R, and tapping R again switches it back to a fast reload.',
      'Holding R for a silent reload now also keeps its first sound quiet, such as the AK-47\'s at 0.13 s, as CS2 has done since October 28.',
      'Imported and exported CS2 configs carry cl_weapon_stealth_reload_toggle. Weapon stats and movement were checked against CS2\'s December 1 build and have not changed.',
    ]},
    {id: 'shot-response', title: 'Shot response', items: [
      'Your gunshot sound starts when the weapon fires, including between rendered frames in Duel, Aim Botz and Deathmatch.',
      'Range hit tests reuse the animated target vertices across entry, exit and pellet rays. Shotguns still score each pellet against the displayed model.',
      'Tracers share one muzzle position per shot. Rounds without a tracer skip its visibility checks.',
    ]},
    {id: 'frame-performance', title: 'Smoother frames in Duel, Aim Botz, Deathmatch and Range', items: [
      'Bot respawns reuse their character rig in place, bot animations share pruned clip templates with lazy actions, and the radar pre-bakes static map walls once instead of redrawing thousands of boxes every tick.',
      'Imported maps skip unused scene-light shader work on baked static surfaces, actor shadows render in a single batched draw call, and solid-ray occlusion checks use a single-pass grid with early exit.',
      'In-game HUD updates only re-render when displayed values change, and Range, Pop and scoped views skip redundant scene passes, matrix walks and DOM style writes.',
    ]},
    {id: 'native-weapon-bob', title: 'Weapon bob while moving, ported from CS2', items: [
      'Your weapon now moves the way CS2\'s does while you walk, run, strafe and jump. It eases back and down as you speed up, swings with your stride and leans into strafes. It settles when you stop.',
      'It replaces the old 2 mm wobble. The port reproduces CS2\'s own code exactly on 1,184 test frames, including slower, smaller bob while scoped.',
      'The camera, crosshair and bullets are unchanged; only the weapon model moves.',
    ]},
    {id: 'mouse-motion', title: 'Fast mouse movement', items: [
      'Range and Duel use the individual mouse movements a browser supplies in a single update. A quick change of direction keeps its timing and your directional sensitivity.',
      'In Duel, reversing at the upper or lower look limit now moves the view on the first count, even before the next simulation tick.',
    ]},
    {id: 'map-frustum-and-shot-grid', title: 'Faster imported maps, gunshots and round restarts', items: [
      'Large imported map meshes split into spatial chunks sharing the same GPU buffers so off-screen geometry is culled, cutting submitted triangles by 42% on Ancient Blitz and 19% on aim_redline.',
      'Bullet penetration and movement collision on imported maps now use the spatial ray grid instead of scanning all 7k–186k map boxes per shot, keeping penetration and movement outputs identical.',
      'Round restarts reuse cached map indices and bot rigs in place, spawn immunity shares cached translucent materials, and combat effect shaders pre-warm on load.',
    ]},
    {id: 'native-look-sway', title: 'Weapon sway when you turn, ported from CS2', items: [
      'Your weapon now trails a little behind fast turns and flicks, then recentres, as in CS2. Only the weapon moves; your aim, crosshair and shots are exactly where they were.',
      'It follows CS2\'s own code: the turn rate over the last 1/16 s, smoothed, shifts the weapon. The port matches the game exactly on 570 test frames, including turning while running.',
      'Together with the bob, this covers CS2\'s weapon movement while you move and turn.',
    ]},
    {id: 'native-burst-motion', title: 'Glock and FAMAS burst switch motion, ported from CS2', items: [
      'Switching burst mode on the Glock or FAMAS now tips the weapon briefly, as in CS2, and holds it slightly lower while burst mode is on.',
      'It matches CS2\'s own code exactly on 590 test frames, including switching while running. Shots, timing and accuracy are unchanged.',
    ]},
    {id: 'routing-and-audio-perf', title: 'Smoother bot routing, footsteps & range guides', items: [
      'Bot grid pathfinding on large maps now uses an incremental resumable BFS over flat CSR obstacle buckets instead of flood-filling the entire map on every new start cell, keeping routes bit-identical while cutting roaming tick spikes.',
      'Spatial audio cover routing reuses flat AABB bounds and scratch buffers, bot awareness checks use fast occlusion early-exit, and footsteps on imported maps skip linear scans over all 7k–186k map boxes.',
      'Range wall spray guides skip redundant 768×768 GPU canvas uploads during unchanged end-of-loop hold frames and static previews.',
    ]},
    {id: 'ancient-bullet-collision', title: 'Ancient: no more invisible walls at corners', items: [
      'Shots past the outside corner of a wall on Ancient no longer hit an invisible wall or count as a wallbang. Bullets now meet the map\'s real surfaces from CS2\'s physics, as in the game.',
      'A wall made of several collision pieces now counts as one wall with one thickness, and two thin walls close together keep the air between them.',
      'Grenade-only clip brushes no longer stop bullets or players, as in CS2. Ancient waits for its bullet surfaces before a round starts.',
    ]},
    {id: 'redline-bullet-collision', title: 'aim_redline: bullets meet the real surfaces too', items: [
      'Aim Botz and Deathmatch on aim_redline now use the same fix as Ancient: shots past corners fly clear instead of hitting an invisible edge, and a wall counts as one thickness.',
      'Also corrected a fault in Ancient\'s new bullet surfaces that could have put a few stray triangles in the wrong place.',
    ]},
    {id: 'swapped-mouse-buttons', title: 'Swapped mouse buttons', items: [
      'Holding your primary mouse button keeps automatic fire going while you aim, including when you swap the buttons in Windows.',
    ]},
  ] satisfies readonly ChangelogSection[],
} as const satisfies ChangelogRelease;

// Append new releases without rewriting the previously published entries.
export const changelogHistory = [
  {
    id: 'update-49d8ea6',
    title: 'Previous update (49d8ea6)',
    baselineCommit: '06774a9',
    sections: [
      {id: 'duels', title: 'AI Duel & arenas', items: [
        'Bots remember recent sightings and nearby re-peeks without tracking you through walls. Hit feedback updates on the damage frame; player and AI share armor-aware aim punch and new constrained death falls.',
        'Authored points of interest create coherent cover, routes and props, with corrected top surfaces. One- and two-bot arenas can be made smaller.',
        'Bots vary holds, hear weapon-specific sound ranges and approach quietly in small duels. Beginner peeks and mid-level difficulty are rebalanced without weakening level 10/10+.',
      ]},
      {id: 'weapons', title: 'Weapons & actions', items: [
        'Expanded firearm data and loadouts, including sidearm-only practice, scopes, burst modes and R8 alternate fire.',
        'Native draw, reload, inspect and supported firing animations; knife choices, weapon-specific bot grips and dropped-weapon pickups.',
        'Native muzzle flames and pooled, instant-hit cosmetic tracers. Suppressed guns leave no tracer.',
      ]},
      {id: 'progression', title: 'XP, credits & achievements', items: [
        'Local XP, levels, a credit wallet and one-time milestones; eligible cosmetics are purchased rather than automatically owned.',
        'Permanent achievements track combat, technique, training, collection and career goals.',
        'Bot difficulty has twice its previous XP weighting. Credits keep paying after level 100.',
      ]},
      {id: 'collection', title: 'Cosmetics & owned collection', items: [
        'All 20 special knife families, both stock knives, 557 knife finishes, native inventory previews, gloves and bot agents.',
        'Owned-only collections are scoped to the selected gun, with a separate Unlocks shop. Selecting a gun with owned finishes keeps Loadout open at its finishes.',
      ]},
      {id: 'performance', title: 'Performance & browser play', items: [
        'Batched impacts and scenery, bounded asset caches, and less work for idle or hidden ranges.',
        'Adaptive and performance quality, frame limits, an optional FPS counter and supported-browser shortcut protection.',
        'Confirmed mouse capture prevents accidental drag-only aiming after switching drills. Animated barrel anchors and bounded effects avoid per-shot GPU allocations.',
      ]},
      {id: 'hearing', title: 'Hearing practice', items: [
        'Locate hidden native footsteps and shots on an overhead board, with direction/distance feedback, replay and session history.',
        'Headphone, stereo and mono profiles, HRTF/equal-power spatialization, surface choices, muffling and level calibration.',
      ]},
    ],
  },
] as const satisfies readonly ChangelogRelease[];

export const changelogReleases: readonly ChangelogRelease[] = [latestChanges, ...changelogHistory];

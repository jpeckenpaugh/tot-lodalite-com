# The Tower of Tides
## Lodalite retro RPG · Project manager brief

**Working title · HTML5 · Single player · 20–40 minutes**

Build a small, complete adventure in the tradition of early console party RPGs. The first test is whether choosing four commands and watching a round unfold is fun. The second is whether players care enough about the island to climb the tower and see the light return.

Keep the four classes, one island, one town and one tower central. Treat names, stats, content counts and implementation choices below as starting proposals. Adjust them through playtesting. Use original maps, characters, dialogue, interfaces and artwork or appropriately licensed assets.

## The adventure

For a hundred years a crystal atop the northern tower has held back the sea. Three nights ago the light went out. Forest creatures turned hostile and the tower's mechanical guardians awoke. Four travelers arrive by boat at South Harbor.

From the dock, the player can see the dark tower. In Driftwood Village the elder asks the party to relight it. The player crosses the woods, climbs five floors, defeats the Tidekeeper and restores the crystal. Show the beam reaching the harbor, change the elder's dialogue and offer a clear ending. Let the player revisit the village afterward.

**First playable route** — Start with a dock, an elder, one fight, one tower room and a working crystal. Play the entire route before multiplying maps, monsters or shops. Preserve a quick way to run this scenario for regression tests.

## Delivery plan

| Milestone | Work | Demonstration required |
|---|---|---|
| 1 · Battle | Four heroes, three enemies, portraits, basic commands, one signature move each, HP, MP, XP and gold | Win and lose a seeded fight. Repeat the same inputs and reproduce the result. Confirm victory pays once. |
| 2 · Island | Tile movement, terrain, encounters, map transitions and the first playable route | Walk from the dock to the elder and tower, finish the quest and see the island change. Return from combat on the correct tile. |
| 3 · Village | Dialogue flags, inn, shops, temple, inventory and local saves | Buy and use a potion, revive a hero, rest, reload and verify the party, location, gold and quest state. |
| 4 · Tower | Expand to five floors, add chests, gates, miniboss and final boss | Ascend and backtrack. Verify opened chests stay empty, defeated bosses stay defeated and every required door can be opened. |
| 5 · Full playthrough | Leveling, equipment, remaining abilities, pacing, ending and presentation | Finish from a fresh save without developer controls or mandatory grinding. Confirm defeat recovery and a mid-run reload. Record time and party level. |

At each milestone, provide a playable build, short test instructions, known issues and the next decision that needs playtest evidence. If time runs short, cut optional quests, cosmetic controls, equipment variants and extra enemies first. Protect the complete route and the four distinct combat roles.

## Party

Use a fixed party with editable names and optional portrait rerolls. Keep stable character IDs independent of names and appearance.

| Hero | Class | Color | HP | MP | STR | DEF | MAG | AGI |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Aldric | Warrior | Red | 40 | 0 | 9 | 8 | 1 | 3 |
| Mira | Monk / healer | Green | 30 | 20 | 5 | 4 | 8 | 6 |
| Orin | Mage | Purple | 20 | 30 | 2 | 2 | 10 | 5 |
| Rowan | Archer | Gold | 28 | 0 | 7 | 4 | 2 | 9 |

Everyone can attack, defend, use an item or attempt escape. Implement the first ability in each row for milestone 1. For the full adventure, start with the first two and unlock the others in order.

| Class | Starting abilities | Level 3 | Level 5 | Level 7 |
|---|---|---|---|---|
| Warrior · sword | Protect intercepts a hit for an ally. Power Strike trades accuracy for damage. | Brace reduces damage for the party for one round | Improved Protect | Improved Power Strike |
| Monk · staff | Heal restores HP. Meditate restores MP. | Purify clears ailments | Revive restores a fallen ally | Improved Heal |
| Mage · wand | Fire burns one target. Lightning exploits machines. | Ice slows a target | Inferno hits all enemies | Improved Lightning |
| Archer · bow | Double Shot fires twice. Aim guarantees a critical hit next turn. | Poison Arrow deals damage over time | Volley hits all enemies | Improved Aim |

Brace and upgraded moves are suggested ways to fill progression slots. Level 9 can improve each hero's signature ability again if needed. Test whether free physical skills need a cooldown or setup turn. Keep basic attacks useful.

## Exploration and town

Start with a 48 × 48 tile island. Aim for a crossing in under a minute without encounters. Show one party leader, move in four directions and block mountains and water. Favor roads for safe travel and woods for extra fights. Suppress encounters in town and immediately after a battle or map transition.

| Place | Purpose |
|---|---|
| South Harbor | Arrival, view of tower and visual payoff at the end |
| Driftwood Village | Safe hub, supplies and quest giver |
| Whispering Woods | Early encounters and optional leveling |
| Old Stone Bridge | Landmark on the route north |
| Eastern Beach | Optional treasure |
| Abandoned Shrine | Optional side quest |
| Northern Mountains | Frame the tower entrance and bound the map |

Keep Driftwood to roughly one screen and 6–8 NPCs. The elder gives the quest and hints that machines fear lightning. The inn restores HP and MP, the temple revives fallen heroes, the blacksmith sells gear, the apothecary sells supplies and the tavern offers rumors. Use simple menus for buildings.

Track the main quest through available, accepted, guardian defeated and crystal restored. Make the next objective visible. If the party reaches the tower early, give clear directions or let them proceed and reconcile the elder's dialogue. Never require an undocumented conversation to finish.

Optional hooks include finding a fisher's missing pet on Eastern Beach and returning a shrine offering from the woods. Reward exploration with supplies or accessories. Neither quest gates the tower.

## Tower encounters

Use five handcrafted maps of about 20 × 20 tiles each. Give every floor a recognizable landmark, an obvious route back and one reason to explore off the main path.

| Floor | Setting | Encounter lesson |
|---|---|---|
| 1 | Overgrown ruins | Slimes, rats and bats teach targeting. Put a potion in an obvious chest. |
| 2 | Flooded chambers | Crabs and water spirits teach Lightning. A switch drains a passage. |
| 3 | Ancient barracks | Sentries introduce armor. The Iron Warden guards the stairs. |
| 4 | Arcane laboratory | Repair drones sustain constructs. Prioritize targets and manage ailments. Offer a healing fountain. |
| 5 | Crystal sanctuary | Give the party a chance to prepare, then face the Tidekeeper and interact with the crystal. |

**Iron Warden** has high physical defense. Signal its lightning weakness before the fight and show the extra damage on hit. Ensure depleted MP cannot trap the player.

**Tidekeeper** starts with physical attacks and shields. At 65% HP it summons a limited number of minions. At 32% HP it begins charging a party-wide attack. Announce the charge before the next command selection so the party can defend, protect and heal. Trigger each phase transition once. Test with a fallen hero and with a hit that skips a threshold.

### Bestiary seed values

| Enemy | HP | Weakness | Behavior |
|---|---:|---|---|
| Green Slime | 8 | Fire | Basic attack |
| Blue Slime | 14 | Lightning | Water attack |
| Wild Rat | 10 | Physical | Fast bite |
| Night Bat | 12 | Arrows | Evasive |
| Thorn Beast | 24 | Fire | Poison |
| Forest Bear | 40 | Fire | Heavy hit |
| Reef Crab | 28 | Lightning | Guard |
| Water Spirit | 35 | Lightning | Slow |
| Scout Bot | 30 | Lightning | Fast attack |
| Iron Sentry | 55 | Lightning | Armored guard |
| Arcane Wisp | 32 | Physical | Magic attack |
| Repair Drone | 38 | Arrows | Repair an ally |
| Crystal Slime | 65 | Ice | Magic resistance |
| Ancient Construct | 90 | Lightning | Charged strike |
| Iron Warden | 180 | Lightning | Miniboss |
| Tidekeeper | 450 | Phase dependent | Final boss |

Aim for 12–16 enemies including bosses. Reuse behaviors through data. A rare Golden Slime with bonus gold is a stretch goal.

## Combat and presentation

1. Show enemies on the left, the four heroes on the right and a command panel below. Include HP, MP, target selection and a short battle log.
2. Collect commands for living heroes. Allow edits before committing. Choose enemy actions from simple behavior rules.
3. Activate defense and protection before attacks so the slow Warrior can intercept. Resolve other actions by agility with deterministic tie-breaking.
4. Skip fallen actors. Redirect attacks against defeated enemies to a valid target. Avoid consuming an item when its target is invalid.
5. Apply status effects and expire temporary modifiers. Resolve victory, defeat, escape or another round.
6. Award XP, gold and drops once on victory. Escape returns to exploration without rewards. On defeat, return to town with enough health to try again, even with zero gold.

Add Repeat Last Actions and a cancelable Auto Battle early for routine fights. Revalidate commands each round. Default automation to conserving items and stop at boss warnings. Use terrain backdrops, subtle idle motion, hit flashes, floating damage and a short defeat dissolve. Keep text readable and distinguish classes by icons as well as color.

## Progression and economy

Use integer arithmetic. Start with shared party XP to keep all four heroes viable. Target a normal finish at level 7–8 and cap at 10.

| Level | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Cumulative XP | 0 | 20 | 60 | 120 | 220 | 360 | 550 | 800 | 1,100 | 1,500 |

Plan roughly 24 pieces of equipment across weapon, armor and accessory slots. Show stat changes before purchase. Start with five consumables.

| Item | Effect |
|---|---|
| Potion | Restore 30 HP |
| Greater Potion | Restore 100 HP |
| Ether | Restore 15 MP |
| Antidote | Remove poison |
| Phoenix Leaf | Revive one hero |

Set prices and encounter rewards together. Check whether the first few victories fund a useful purchase and whether a player can afford recovery before the tower. Tune using actual runs.

## Art and implementation

Use [DiceBear](https://www.dicebear.com/styles/) portraits. Test Pixel Art for heroes and villagers, Bottts for machines, Blobs for slimes, Critters and Bears for wildlife, Cats and Dogs for pets. Compare these together in the first battle before generating the full set. Try a common 48 or 64 pixel frame, palette and dark background. Use separate, simple original tile sprites for walking.

Bundle selected portraits at build time. Record the style, version, seed, options, creator and license. Check each style's terms and include required credits. Use a curated local pool for rerolls so a playthrough needs no avatar service.

**Default technical approach** — Static HTML5, Canvas 2D maps and battles, HTML/CSS menus, JavaScript rules, JSON content and localStorage saves. Inspect the existing Lodalite host before choosing the implementation. If an existing Rust/Wasm game interface makes integration simpler, reuse it. Keep the initial demo free of backend dependencies.

- Separate simulation, content and rendering. Accept commands and emit events so rendering and animation timing cannot alter outcomes.
- Use a seeded random generator for encounters, combat and drops. Keep cosmetic randomness separate. Save generator state, map and position, party, inventory, gold, quest flags, opened chests, switches and defeated bosses in a versioned save.
- Save at safe exploration boundaries. Offer Continue and New Game. Handle invalid saves visibly and confirm before overwriting progress.
- Support keyboard and touch for movement, confirm, cancel and menus. Verify the battle UI on desktop and a narrow phone screen.
- Keep maps, enemies, abilities, items, dialogue and encounter tables editable as data. Validate IDs, destinations and reward references.

Example enemy record for discussion

```json
{
  "id": "iron_sentry",
  "name": "Iron Sentry",
  "avatar": { "style": "bottts", "seed": "iron-sentry-01" },
  "stats": { "hp": 55, "attack": 12, "defense": 9, "agility": 3 },
  "weaknesses": ["lightning"],
  "resistances": ["physical"],
  "abilities": ["attack", "guard"],
  "rewards": { "xp": 24, "gold": 18 }
}
```

## Playtest and release decision

Run a direct route, an exploration-heavy route and a recovery run after defeat. Record completion time, encounters, average rounds, boss attempts, party level, remaining supplies and confusing decisions. Ask players when they first understood each class and whether they knew where to go after each floor.

Ship the POC when a new player can finish unaided, see the island recover and resume a saved game reliably. Check that a reload cannot duplicate rewards, a depleted party can recover, and every class has a useful choice in the final fight. If the run exceeds 40 minutes, first examine encounter frequency and battle duration.

Defer procedural maps, additional islands, multiplayer seats, AI companions, campaign editors, replay viewers and large-scale simulation. A deterministic rules layer leaves those options open. The first deliverable is one enjoyable battle.

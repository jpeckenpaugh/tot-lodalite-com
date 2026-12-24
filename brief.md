# The Tower of Tides — Immersion sprint

**For the project manager agent** · [Live build](https://tot.lodalite.com/) · Companion to `concept.md`

> “I never ‘enter the RPG world’ as a player, I am always ‘demo-ing the concept of an RPG.’”

Make the player feel like they switched on an 8-bit console and stepped into a world. The browser supplies the screen and controls. The game owns every pixel inside the picture.

## Scope and first decision

Keep the existing five-minute route. Begin at South Harbor, meet Elder Maren, enter the sanctuary, defeat the Tidebound Trio, restore the light and return to Driftwood. Preserve the working combat rules, party, quest flags, rewards and postgame. This brief supersedes earlier presentation guidance where the two conflict, including the persistent objective, HTML menus and visible enemy weaknesses.

**First review deliverable — a playable walk from the dock to the elder.** Show the idle harbor, walking, opening and closing the party menu, and speaking to Maren. Review at actual play size before restyling every screen. If the harbor still looks like a webpage after the header disappears, revisit the camera, tile scale and composition.

Defer the larger island, five floors, economy, leveling, additional enemies and balance pass. Keep the current implementation language and host where practical. No emulator or engine rewrite is required.

## What the player should experience

### 1. Turn on the console

Open on an original pixel-art seascape. Waves move below a distant, dark tower. Show the title and a blinking **PRESS START**. Start goes directly into the adventure when there is no save. Offer Continue only if a working save exists.

Remove the genre, playtime, platform, feature list, promotional copy and second layer of branding. Tell the story once. Let the dark tower pose the question and Maren explain why it matters.

### 2. Arrive at South Harbor

Fill the game picture edge to edge with water, planks, shoreline, trees and the road north. Make Aldric easy to find by silhouette and contrast. Give the player control quickly. A short exchange can establish direction.

> **Rowan**  
> The beacon’s dark.  
> Let’s find the elder.

Show a stretch of road disappearing beyond the screen. Follow the party leader as the player moves. Use the existing island at a closer scale or recompose its tiles enough to reveal the village on approach. A glimpse of the tower in the opening establishes the destination. The whole route needn’t fit in a single frame.

During ordinary movement, **only the world is visible**. Remove the header, title, location breadcrumb, journal, currency, potion count, quest diamond, prompts, notifications and decorative page background. No replacement HUD, even a pixelated one.

### 3. Find the elder

Use the road, an open square, a distinctive staff and Maren’s position to draw attention. Face her and press A to talk. A short, opaque dialogue window appears inside the picture, with square corners, a double pixel border, bitmap text and a blinking continuation mark. A reveals the line or advances it. Closing the window returns the whole screen to the world.

> **Maren**  
> Three nights ago, the light  
> went out. Each morning the  
> sea comes a little closer.
>
> Take the north road.  
> Wake the crystal before  
> the next high tide.

Repeat the direction when spoken to again. Put an optional one-line reminder in the pause menu. Make usable doors respond to walking into them. A closed house can answer “Locked.” Avoid painting invitations that silently do nothing.

### 4. Check the party

Start opens an in-game menu. Show Aldric, Mira, Orin and Rowan, their classes, numerical HP/MP, gold and inventory. Keep status and items within a few cursor movements. Support B to go back and Start to resume. Only expose working options. Preserve earned XP even if leveling comes later.

### 5. Fight in the sanctuary

Carry the sanctuary’s stonework, water and torchlight into battle. Place the slime, rat and bat together on the ground at left. Line up four recognizable heroes at right. Use sword and shield, monk’s wraps, robes and staff, and bow to distinguish roles. Give the acting hero a short step forward. Indicate targets with a small cursor.

Reserve a fixed lower band for commands, numerical party status and temporary messages. Use a simple text list and pointer. Show the skill name directly, such as Protect or Fire. Show costs when selecting magic. Replace the scrolling chronicle with one readable event at a time. Keep panel geometry fixed as text changes. In the current build, the Auto control moved enough between rounds for a click at its previous location to select Escape.

Preserve four orders per round, correction before commitment, automatic retargeting and Auto selection. Keep Auto a deliberate menu choice. Give Escape a distinct confirmation. Replace permanent enemy cards, weakness labels and bars with hit reactions and brief feedback such as “Fire scorches the slime!” Teach weaknesses through results. Keep enough time to read them.

### 6. Bring the light home

Give the crystal a moment on screen. Change its palette, send a beam upward and show the same harbor composition from the opening with light reflected on the water. Present XP and gold in a compact game window. Let the player walk back to Maren and hear her changed dialogue. Finish in the restored world with full control. Remove the web-style victory summary, large call-to-action and quest-complete toast.

## Proposed display and input contract

These are implementation defaults for the first review. Preserve the visual result if the current renderer needs different internals.

| Area | Direction |
|---|---|
| Picture | One logical 256 × 240 framebuffer. 16 × 15 visible tiles at 16 × 16. Tall actors may use 16 × 24 sprites with feet anchored to one tile. |
| Scaling | Nearest-neighbor, whole-number scaling where space permits. Fit smaller screens without cropping or stretching. Center with plain dark margins. |
| Art | Restricted shared palette, hard pixel edges, consistent lighting. Use palette changes for glow and water. Remove CSS gradients, blur, translucent cards, shadows and rounded pills. |
| Type | Original or licensed 8 × 8 bitmap font. Allow for borders and cursor space within 32 columns. Test long names, text wrapping and numerical status at native resolution. |
| Rendering | Draw maps, sprites, menus, dialogue and combat in the same coordinate system. Keep page layout outside the picture. Retain accessible labels and keyboard focus support. |
| Input | D-pad moves, A interacts or confirms, B cancels, Start opens the menu. Keep arrows/WASD, E/Space, Escape and Enter respectively. Select is optional. |
| Touch | Keep tap travel if reliable. Offer compact virtual controls outside the picture on touch devices. Keep the game visible and prevent page scrolling during play. |

Use existing sprites where they fit. DiceBear remains optional for status portraits if the art matches at native scale. Keep source and license records. Use original artwork and layouts throughout. The reference is the experience of playing a late-1980s console RPG.

## Work order and acceptance

1. **Field prototype.** Establish the picture, camera, controls, bitmap font, dialogue and pause menu. Review the dock-to-elder walk with all overlays closed.
2. **Complete presentation.** Apply that visual language to the title, sanctuary, battle, rewards and restored harbor. Preserve game state across transitions.
3. **Playtest and revise.** Have a fresh player start without narration or an external guide. Observe where they hesitate. Fix unclear routes with scenery, character placement or dialogue before adding interface elements.

### Release checks

- [ ] An unlabeled screenshot of normal exploration shows a place and a character. No webpage furniture or permanent instructions are visible.
- [ ] A new player finds Maren, learns where to go, enters the tower and returns after victory without a quest marker. The pause menu lets a returning player recover the objective.
- [ ] A keyboard-only run and a phone-sized touch run both reach the ending. No page scrolling, clipped dialogue, blurred sprites or controls covering the world.
- [ ] Queue four orders, change an earlier choice, try Auto and cancel Escape. Verify that changing message lengths never shifts a target under the pointer.
- [ ] Win the fight, receive rewards once, see the light return and hear Maren acknowledge it. Reopening the menu preserves state.
- [ ] Compare the same harbor view before and after victory. The player can tell what changed with the dialogue closed.

**Return for review** with a playable URL, a short uninterrupted capture from title to first conversation, paired harbor screenshots, a battle screenshot and a note on any remaining navigation or readability issues. Report what players understood without coaching. The central question is whether they remember exploring Driftwood or operating a demo.

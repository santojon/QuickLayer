# Cards

While the Quick Access menu is open, a few cards left of it show what you have
been playing. The game running now comes first, as **Current session**, with
its time so far; the others, as **Recently**, each say why they are there, like
"Played 3 times this week". A game's name and its reason take one line each; on
the card that has the focus, they move to show the rest.

<p align="center">
  <img src="../assets/screenshots/cards-stack.png" alt="The cards stacked beside the Quick Access menu" width="768">
</p>

## Layout and look

The **Cards** section of the panel sets how they are drawn:

- **Layout**: stacked beside the menu, a centered list, a centered grid of 2, 3,
  4 or 6 blocks (**Grid size**), with the text below or beside the picture, or a
  panel beside the menu, as tall as the space between the client's bars.
- **Picture on each card**, **Picture in the list**, **Picture in the grid** and
  **Picture in the panel**, one for each layout: the game's icon, cover or
  banner, or an icon for the kind of card; with **Show icons** off, the cards
  have none.
- **Cards' look**: native, like the client's own surfaces, or QuickLayer's
  clean one. In the panel, native sets the cards on one background, in the
  menu's colour, and clean gives their text a stronger shadow.
- **Show the game running now** keeps the first card for the current session.
- **Show cards** hides them all; QuickLayer keeps recording.

Every colour and size of the cards is one of the core's `--ql-*` tokens, so a
theme can restyle them.

When something widens the menu, like another plugin's column or the friends'
chat, the cards step aside until it narrows again. **Reload the cards** in the
panel draws them anew.

## When there is little to say

With no history yet, one dim note says to play something; with too little
play to tell what matters, it says so instead of guessing. The same note says
when capture is paused or not available.

## What a card does

Selecting a card opens its game in the statistics. In the panel it opens the
game's play beside the card, with **Open statistics** at the end, and a second
touch closes it. With the controller, **Go to the cards**, on top of
QuickLayer's panel, leads to them, and B or Right comes back.

The options button opens a menu with **See in QuickLayer**, **Game page**,
**Play** (or **Back to the game** for the one running) and **Hide from the
cards**; a card has no menu in the panel. A hidden game is listed at the end of
the **Cards** section, with **Show** to bring it back.
